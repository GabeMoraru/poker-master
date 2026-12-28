/* The coach: `advise(view)` explains the best option for the seat to act. What each is worth comes from the preflop
   strategy (preflop.ts), or after the flop from the solver (weigh.ts). It sees a PlayerView only,
   never a hidden card, and the same view always gets the same advice. Pure. */
import {sameAction, type Advice, type Exploit, type Numbers, type OptionValue, type Picture} from './advice.ts';
import {idOf} from './cards.ts';
import {explainPostflop, type Situation} from './explain.ts';
import {equityAgainst, HAND_COUNT, handIndex, touches, type Weights} from './hands.ts';
import {readBoard, readHolding} from './holding.ts';
import {advisePreflopView} from './preflop.ts';
import {tendencyOf, type Reads} from './reads.ts';
import type {Decision, Solver, SolveSpec} from './solver.ts';
import {potNow, type PlayerView} from './view.ts';
import {optionsFrom, weigh, winnablePot, type Weighed, type WeighOptions} from './weigh.ts';

export {closeCall, sameAction, valueOf} from './advice.ts';

/** an opponent-specific play is worth pointing out from this share of the pot (and dollars) up */
const EXPLOIT_POT_SHARE = 0.03;
const EXPLOIT_DOLLARS = 1;

export function advise(view: PlayerView, reads?: Reads, options: WeighOptions = {}): Advice {
  if (view.street === 'preflop') return advisePreflopView(view, reads);
  const weighed = weigh(view, options);
  const {restore} = weighed;
  const advice = explain(weighed, reads);
  const redraw = (picture: Picture): Picture =>
    picture.kind === 'outs' ? {...picture, cards: picture.cards.map(restore)} : picture;
  return {
    ...advice,
    pictures: advice.pictures.map(redraw),
    steps: advice.steps.map((step) => ({
      ...step,
      cards: step.cards?.map(restore),
      picture: step.picture && redraw(step.picture),
    })),
  };
}

function explain(weighed: Weighed, reads: Reads | undefined): Advice {
  const {view, spec, player, opponent, own, solver, decision, theirs, equity, options: ranked, isCloseCall} = weighed;
  const hole = view.hole.map(idOf);
  const {board} = spec;
  const {callAmount} = view.legal;
  const pot = potNow(view);
  const best = ranked[0];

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

const withoutCards = (weights: Weights, cards: number[]): Weights =>
  weights.map((w, i) => (w && touches(i, cards) ? 0 : w));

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
  return {
    action: top.action,
    seat: opponent,
    gain,
    seen: tendency.seen,
    lesson: `${tendency.lesson[top.action.type]}.`,
  };
}
