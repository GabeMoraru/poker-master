/* The coach: `advise(view)` weighs every option for the seat to act and explains the pick. Before the flop it reads the
   preflop strategy (preflop.ts); after it, a solver (solver.ts) on the hands each player can hold (ranges.ts). It sees a
   PlayerView only, never a hidden card, and the same view always gets the same advice. Pure. */
import type {Advice, Exploit, Numbers, OptionValue} from './advice.ts';
import {idOf, rankOf, suitOf, SUITS, type Card} from './cards.ts';
import {explainPostflop, type Situation} from './explain.ts';
import {BIG_BLIND, type Action} from './game.ts';
import {equityAgainst, HAND_COUNT, handIndex, strengthsOn, touches, type Weights} from './hands.ts';
import {readBoard, readHolding} from './holding.ts';
import {advisePreflopView} from './preflop.ts';
import {headsUpSpot, narrowByStrength, postflopOrder, rangesAtStart, strongestOf, toRange} from './ranges.ts';
import {tendencyOf, type Reads} from './reads.ts';
import {Solver, type Decision, type SolveSpec, type SolverAction} from './solver.ts';
import type {PlayerView} from './view.ts';

/** options within this share of the pot of each other are as good as equal */
export const CLOSE_CALL_POT_SHARE = 0.02;
/** ...and never finer than this many dollars */
const CLOSE_CALL_DOLLARS = 0.25;
/** an opponent-specific play is worth pointing out from this share of the pot (and dollars) up */
const EXPLOIT_POT_SHARE = 0.03;
const EXPLOIT_DOLLARS = 1;

export const closeCall = (pot: number) => Math.max(CLOSE_CALL_DOLLARS, CLOSE_CALL_POT_SHARE * pot);

export interface AdviseOptions {
  /** solver passes, fewer for a quick bot (default: the solver's own) */
  iterations?: number;
  /** a bet or raise of your own to weigh too (its total on this street) */
  alsoTo?: number;
}

export function advise(view: PlayerView, reads?: Reads, options: AdviseOptions = {}): Advice {
  if (view.turn !== view.seat) throw new Error(`advise: seat ${view.seat} is not to act`);
  if (view.street === 'preflop') return advisePreflopView(view, reads);
  const {renamed, restore} = renameSuits(view);
  const advice = advisePostflop(renamed, reads, options);
  return {...advice, steps: advice.steps.map((step) => ({...step, cards: step.cards?.map(restore)}))};
}

/** The same spot with its suits in a standard order (and the flop's cards too), so the sampled runouts and river cards,
    and with them the advice, never depend on which suit is which. */
function renameSuits(view: PlayerView): {renamed: PlayerView; restore: (card: Card) => Card} {
  const high = (cards: Card[]) => [...cards].sort((a, b) => idOf(b) - idOf(a));
  const flop = view.board.slice(0, 3);
  const later = view.board.slice(3);
  const value = (cards: Card[], suit: string) =>
    cards.reduce((sum, card) => sum + (suitOf(card) === suit ? 2 ** (idOf(card) >> 2) : 0), 0);
  const weight = (suit: string) => [flop, ...later.map((card) => [card]), view.hole].map((cards) => value(cards, suit));
  const order = [...SUITS].sort((a, b) => {
    const [x, y] = [weight(a), weight(b)];
    const at = x.findIndex((v, i) => v !== y[i]);
    return at < 0 ? 0 : y[at] - x[at];
  });
  const rename = (card: Card): Card => `${rankOf(card)}${SUITS[order.indexOf(suitOf(card))]}`;
  return {
    renamed: {...view, hole: high(view.hole.map(rename)), board: [...high(flop.map(rename)), ...later.map(rename)]},
    restore: (card): Card => `${rankOf(card)}${order[SUITS.indexOf(suitOf(card))]}`,
  };
}

export const potNow = (view: Pick<PlayerView, 'seats'>) => view.seats.reduce((sum, seat) => sum + seat.total, 0);

interface Setup {
  spec: SolveSpec;
  player: 0 | 1;
  /** the one opponent, or null for several at once */
  opponent: number | null;
  own: Weights;
}

function setUp(view: PlayerView, iterations?: number): Setup {
  const {seat, street} = view;
  const board = view.board.map(idOf);
  const mine = handIndex(idOf(view.hole[0]), idOf(view.hole[1]));
  const start = rangesAtStart(view, street);
  const spot = headsUpSpot(view, street);
  if (spot) {
    const player = spot.pair.indexOf(seat) as 0 | 1;
    const ranges = spot.pair.map((s) => toRange(start[s], s === seat ? mine : -1)) as SolveSpec['ranges'];
    return {
      spec: {board, ranges, pot: spot.pot, stack: spot.stack, history: spot.history, minBet: BIG_BLIND, iterations},
      player,
      opponent: spot.pair[1 - player],
      own: start[seat],
    };
  }
  // several players saw this street: the others together are as strong as the best hand among them
  const now = narrowByStrength(view, street, start);
  const others = postflopOrder(view).filter((s) => s !== seat && !view.seats[s].folded);
  const dead = [...board, ...view.hole.map(idOf)];
  const theirs = others.map((s) => now[s].map((w, i) => (w && touches(i, dead) ? 0 : w)));
  const field = strongestOf(theirs, strengthsOn(board));
  const me = view.seats[seat];
  const stack = Math.min(me.stack + me.bet, Math.max(...others.map((s) => view.seats[s].stack + view.seats[s].bet)));
  const [myPut, theirPut] = [Math.min(me.bet, stack), Math.min(view.toMatch, stack)];
  const pot = view.seats.reduce((sum, s) => sum + s.total - s.bet + Math.min(s.bet, stack), 0) - myPut - theirPut;
  // in position: nobody who can still bet acts after this seat
  const order = postflopOrder(view);
  const able = others.filter((s) => view.seats[s].stack > 0);
  const player: 0 | 1 = able.every((s) => order.indexOf(s) < order.indexOf(seat)) ? 1 : 0;
  const ranges = [toRange(field), toRange(now[seat], mine)];
  return {
    spec: {
      board,
      ranges: (player === 1 ? ranges : [ranges[1], ranges[0]]) as SolveSpec['ranges'],
      pot,
      stack,
      history: [],
      minBet: BIG_BLIND,
      iterations,
      crowd: others.length > 1,
      from: {
        player,
        put: player === 1 ? [theirPut, myPut] : [myPut, theirPut],
        lastRaise: view.lastRaiseSize,
        raises: view.raises,
      },
    },
    player,
    opponent: others.length === 1 ? others[0] : null,
    own: now[seat],
  };
}

function advisePostflop(view: PlayerView, reads: Reads | undefined, options: AdviseOptions): Advice {
  const {spec, player, opponent, own} = setUp(view, options.iterations);
  const hole = view.hole.map(idOf);
  const {board} = spec;
  const solver = new Solver({...spec, alsoTo: options.alsoTo});
  const decision = solver.decide();
  const values = optionsFrom(view, solver, decision, player, hole);
  const theirRange = spec.ranges[1 - player];
  const theirs = spread(theirRange.cards, decision.opponentWeights);
  const equity = equityAgainst(hole, board, theirs);
  const {callAmount} = view.legal;
  // a call that ends the hand is worth its exact equity; the solver's own figure is off by a hair where cards block each
  // other
  const call = values.find((option) => option.action.type === 'call');
  if (call && view.street === 'river' && equity !== null)
    call.expectedValue = equity * (winnablePot(view) + callAmount) - callAmount;
  const pot = potNow(view);
  const near = closeCall(pot);
  const topValue = Math.max(...values.map((option) => option.expectedValue));
  // options as good as each other: the one balanced play picks most
  const best = values
    .filter((option) => option.expectedValue >= topValue - 2 * near)
    .reduce((a, b) => (b.frequency > a.frequency ? b : a));
  // moves that balanced play mixes are worth the same: the solver's last few cents must not rank them the other way round.
  // folding is worth exactly nothing, so there the others come down to it instead
  if (best.action.type === 'fold')
    for (const option of values) option.expectedValue = Math.min(option.expectedValue, best.expectedValue);
  else best.expectedValue = topValue;
  const ranked = [best, ...values.filter((o) => o !== best).sort((a, b) => b.expectedValue - a.expectedValue)];
  const isCloseCall = ranked
    .slice(1)
    .some((o) => o.action.type !== best.action.type && o.expectedValue >= best.expectedValue - near);

  const numbers: Numbers = {
    equity,
    potOdds: callAmount ? callAmount / (winnablePot(view) + callAmount) : null,
    foldChance: null,
    foldsNeeded: null,
    equityWhenCalled: null,
  };
  const bet = ranked.find((option) => option.action.type === 'raise');
  const betNumbers = bet && bet === best ? weighBet(view, spec, decision, theirs, hole, bet) : null;
  Object.assign(numbers, betNumbers);
  const situation: Situation = {
    view,
    options: ranked,
    isCloseCall,
    numbers,
    // how the likeliest bet would do, to explain a check
    betInstead: bet && bet !== best ? {option: bet, ...weighBet(view, spec, decision, theirs, hole, bet)} : null,
    holding: readHolding(hole, board),
    texture: readBoard(board),
    pot,
    inPosition: player === 1,
    opponents: view.seats.filter((s, i) => i !== view.seat && !s.folded).length,
    moneyBehind: Math.max(0, spec.stack - (spec.from?.put[1 - player] ?? view.toMatch)),
    theirs: withoutCards(theirs, hole),
    own: withoutCards(own, []),
  };
  return {
    best: best.action,
    options: ranked,
    isCloseCall,
    numbers,
    ...explainPostflop(situation),
    exploit: opponent !== null && reads ? exploit(view, solver, player, hole, ranked, reads, opponent, pot) : null,
    source: opponent !== null && !spec.from ? 'solved' : 'estimated',
  };
}

/** chips this seat can win: what others bet above its stack is not */
function winnablePot(view: PlayerView): number {
  const me = view.seats[view.seat];
  const most = me.total + me.stack;
  return view.seats.reduce((sum, seat) => sum + Math.min(seat.total, most), 0);
}

const spread = (cards: Uint8Array, weights: Float64Array): Weights => {
  const all = new Float64Array(HAND_COUNT);
  weights.forEach((weight, i) => (all[handIndex(cards[2 * i], cards[2 * i + 1])] = weight));
  return all;
};
const withoutCards = (weights: Weights, cards: number[]): Weights =>
  weights.map((w, i) => (w && touches(i, cards) ? 0 : w));

/** the solver's options as moves this seat can really make */
function optionsFrom(
  view: PlayerView,
  solver: Solver,
  decision: Decision,
  player: 0 | 1,
  hole: number[],
): OptionValue[] {
  const hand = solver.classOf(player, hole[0], hole[1]);
  const classes = decision.strategy.length / decision.actions.length;
  const {raise} = view.legal;
  const options: OptionValue[] = [];
  decision.actions.forEach((solved, a) => {
    const action = toAction(solved, solver.spec.stack, raise);
    if (!action) return;
    const value = {
      action,
      allIn: action.type === 'raise' && solved.to >= solver.spec.stack,
      expectedValue: solved.type === 'fold' ? 0 : decision.values[a * classes + hand],
      frequency: decision.strategy[a * classes + hand],
    };
    const same = options.find((o) => sameAction(o.action, action));
    if (same) same.frequency += value.frequency;
    else options.push(value);
  });
  // balanced play mixes only moves worth the same: what is left on a worse one is the solver not quite done, or a hand
  // that never gets here this way
  const top = Math.max(...options.map((option) => option.expectedValue));
  for (const option of options) if (option.expectedValue < top - 2 * closeCall(potNow(view))) option.frequency = 0;
  const total = options.reduce((sum, option) => sum + option.frequency, 0);
  for (const option of options)
    option.frequency = total > 0 ? option.frequency / total : +(option.expectedValue === top);
  return options;
}
function toAction(solved: SolverAction, stack: number, raise: {min: number; max: number} | null): Action | null {
  if (solved.type !== 'raise') return {type: solved.type};
  if (!raise) return null;
  return {type: 'raise', to: Math.min(raise.max, Math.max(raise.min, solved.to >= stack ? stack : solved.to))};
}
export const sameAction = (a: Action, b: Action) =>
  a.type === b.type && (a.type !== 'raise' || b.type !== 'raise' || a.to === b.to);

export interface BetNumbers {
  foldChance: number;
  foldsNeeded: number;
  equityWhenCalled: number | null;
}
function weighBet(
  view: PlayerView,
  spec: SolveSpec,
  decision: Decision,
  theirs: Weights,
  hole: number[],
  bet: OptionValue,
): BetNumbers {
  const to = bet.action.type === 'raise' ? bet.action.to : 0;
  const a = decision.actions.findIndex((s) => s.type === 'raise' && (s.to === to || (bet.allIn && s.to >= spec.stack)));
  const folds = decision.opponentFolds[a];
  const {cards} = spec.ranges[1 - decision.player];
  const calling = new Float64Array(HAND_COUNT);
  let folded = 0;
  let total = 0;
  theirs.forEach((weight, i) => {
    if (weight && !touches(i, hole)) total += weight;
  });
  for (let i = 0; i < cards.length / 2; i++) {
    const at = handIndex(cards[2 * i], cards[2 * i + 1]);
    if (!theirs[at] || touches(at, hole)) continue;
    const share = folds ? folds[i] : 0;
    folded += theirs[at] * share;
    calling[at] = theirs[at] * (1 - share);
  }
  const risk = to - view.seats[view.seat].bet;
  return {
    foldChance: total ? folded / total : 0,
    foldsNeeded: risk / (risk + winnablePot(view)),
    equityWhenCalled: equityAgainst(hole, spec.board, calling),
  };
}

/** the best reply to the way this opponent has been playing, when it clearly beats the balanced one */
function exploit(
  view: PlayerView,
  solver: Solver,
  player: 0 | 1,
  hole: number[],
  balanced: OptionValue[],
  reads: Reads,
  opponent: number,
  pot: number,
): Exploit | null {
  const tendency = tendencyOf(reads[opponent]);
  if (!tendency) return null;
  const options = optionsFrom(view, solver, solver.decide(tendency), player, hole);
  const top = options.reduce((a, b) => (b.expectedValue > a.expectedValue ? b : a));
  const usual = options.find((option) => sameAction(option.action, balanced[0].action))!;
  const gain = top.expectedValue - usual.expectedValue;
  if (gain < Math.max(EXPLOIT_DOLLARS, EXPLOIT_POT_SHARE * pot)) return null;
  return {action: top.action, seat: opponent, gain, text: `${tendency.seen}: ${tendency.lesson[top.action.type]}.`};
}

/** what an option is worth, reading between the coach's sizes for a size of your own */
export function valueOf(advice: Advice, action: Action): number | null {
  const exact = advice.options.find((option) => sameAction(option.action, action));
  if (exact) return exact.expectedValue;
  if (action.type !== 'raise') return null;
  const sizes = advice.options
    .flatMap((o) => (o.action.type === 'raise' ? [{to: o.action.to, value: o.expectedValue}] : []))
    .sort((a, b) => a.to - b.to);
  if (!sizes.length) return null;
  const above = sizes.findIndex((size) => size.to > action.to);
  if (above === 0) return sizes[0].value;
  // shortcut: past the biggest size weighed, each extra dollar is taken to cost 5 cents; after the flop the app asks for
  // the real value instead (AdviseOptions.alsoTo), so this only judges oversized raises before it
  if (above < 0) return sizes.at(-1)!.value - 0.05 * (action.to - sizes.at(-1)!.to);
  const [low, high] = [sizes[above - 1], sizes[above]];
  return low.value + ((high.value - low.value) * (action.to - low.to)) / (high.to - low.to);
}
