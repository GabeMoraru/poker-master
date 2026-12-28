/* Bridges the preflop strategy (src/preflop: amounts in big blinds, seats in acting order) to the game's view: the
   coach's advice in dollars with its hints, the hands each seat can hold, and the reply to a raiser's habits. Pure. */
import {advisePreflop, preflopRange, type PreflopSpot} from '../preflop/index.ts';
import {combos, equityAgainst} from '../preflop/equity.ts';
import {seatName} from '../preflop/reasons.ts';
import {strategyFor} from '../preflop/strategy.ts';
import {
  closeCall,
  sameAction,
  type Advice,
  type Exploit,
  type HintStep,
  type OptionValue,
  type Picture,
} from './advice.ts';
import {idOf, RANKS, type Card} from './cards.ts';
import {dollars, enoughToCall, ordered, percent} from './explain.ts';
import {BIG_BLIND, type Action} from './game.ts';
import {CLASS_OF, fromClassWeights, handIndex, type Weights} from './hands.ts';
import {startingStack, type PublicHand} from './ranges.ts';
import type {Reads, SeatRead} from './reads.ts';
import {potNow, type PlayerView} from './view.ts';

/** a seat's place in the preflop order: 0 acts first, the big blind last */
const placeOf = (hand: Pick<PublicHand, 'players' | 'button'>, seat: number) =>
  hand.players === 2 ? (seat - hand.button + 2) % 2 : (seat - hand.button - 3 + 2 * hand.players) % hand.players;

function spotOf(hand: PublicHand, hero: number, hole: readonly Card[]): PreflopSpot {
  const stacks = Array.from({length: hand.players}, () => 0);
  // only the chips this seat and someone still in can both put in are in play
  const most = Math.min(
    startingStack(hand, hero),
    Math.max(...hand.seats.map((seat, i) => (i === hero || seat.folded ? 0 : startingStack(hand, i)))),
  );
  hand.seats.forEach((_, i) => (stacks[placeOf(hand, i)] = Math.min(startingStack(hand, i), most) / BIG_BLIND));
  const [high, low] = [...hole].sort((a, b) => idOf(b) - idOf(a));
  const suits = high[0] === low[0] ? '' : high[1] === low[1] ? 's' : 'o';
  return {
    players: hand.players,
    hero: placeOf(hand, hero),
    hand: `${high[0]}${low[0]}${suits}`,
    stacks,
    actions: hand.log
      .filter((action) => action.street === 'preflop')
      .map(({seat, type, to}) => ({seat: placeOf(hand, seat), type, to: Math.min(to, most) / BIG_BLIND})),
  };
}

/** the hands a seat gets to the flop with, by how likely it plays each the way it did */
export function preflopWeights(hand: PublicHand, seat: number): Weights {
  const spot = spotOf(hand, seat, ['AS', 'AH']);
  return fromClassWeights(preflopRange(spot, spot.hero));
}

/** the 169 hand classes, strongest first by how often they win against any two cards */
const STRONGEST_FIRST = (() => {
  const any = new Float32Array(169).fill(1);
  const wins = Array.from({length: 169}, (_, hand) => equityAgainst(hand, any));
  return wins.map((_, hand) => hand).sort((a, b) => wins[b] - wins[a]);
})();
const share = (weights: ArrayLike<number>) =>
  Array.from(weights).reduce((sum, weight, hand) => sum + weight * combos(hand), 0) / 1326;

/** the strategy's words are in big blinds; the table's money is dollars */
const inDollars = (text: string) =>
  text.replace(/([\d.]+) big blinds/g, (_, blinds: string) => dollars(+blinds * BIG_BLIND));

export function advisePreflopView(view: PlayerView, reads?: Reads): Advice {
  if (view.turn !== view.seat) throw new Error(`advise: seat ${view.seat} is not to act`);
  const spot = spotOf(view, view.seat, view.hole);
  const solved = advisePreflop(spot);
  const {legal} = view;
  const options: OptionValue[] = [];
  let best: OptionValue | undefined;
  solved.options.forEach((option, i) => {
    let action: Action = {type: option.type as 'fold' | 'check' | 'call'};
    if (option.type === 'raise') {
      if (!legal.raise) return;
      const to = Math.round(option.to * BIG_BLIND);
      action = {type: 'raise', to: Math.min(legal.raise.max, Math.max(legal.raise.min, to))};
    }
    const value: OptionValue = {
      action,
      allIn: option.allIn,
      expectedValue: option.ev * BIG_BLIND,
      frequency: option.freq,
    };
    options.push(value);
    if (i === solved.best) best = value;
  });
  options.sort((a, b) => b.expectedValue - a.expectedValue);
  best ??= options[0];
  const ranked = [best, ...options.filter((option) => option !== best)];
  const pot = potNow(view);
  const hand = CLASS_OF[handIndex(idOf(view.hole[0]), idOf(view.hole[1]))];

  const raises = view.log.filter((action) => action.type === 'raise');
  const raiser = raises.at(-1);
  const theirs = raiser && preflopRange(spot, placeOf(view, raiser.seat));
  const equity = theirs ? solved.equity : null;
  const {callAmount} = legal;
  const potOdds = callAmount && raiser ? callAmount / (pot + callAmount) : null;

  const win: (Picture & {kind: 'win'}) | null = equity === null ? null : {kind: 'win', equity, needed: potOdds};
  const raisers: Picture | null = theirs
    ? {kind: 'range', whose: 'raiser', raise: Array.from(theirs), stay: Array.from(theirs, () => 0), hand: null}
    : null;
  const yours = yourRange(spot, legal.callAmount === 0, legal.raise !== null);
  // your own hand exactly as the options say it
  const often = (...types: Action['type'][]) =>
    ranked.reduce((sum, option) => sum + (types.includes(option.action.type) ? option.frequency : 0), 0);
  yours.raise[hand] = often('raise');
  yours.stay[hand] = often('call', 'check');
  const pictures = [{...yours, hand}, win, raisers].filter((p) => p !== null);

  // what a player asks: how tight is this spot, what is my hand good for against it, and what comes after a call
  const steps: HintStep[] = [];
  const canHitBig = hitsBig(view.hole);
  if (raiser && theirs && equity !== null) {
    const width = Math.max(0.01, share(theirs));
    const strong = width < 0.12 ? 0 : width < 0.16 ? 1 : 2;
    const from = seatName(placeOf(view, raiser.seat), view.players).toLowerCase();
    steps.push({
      question: raises.length > 1 ? 'How strong is that re-raise?' : 'How strong is that raise?',
      clue: view.players > 2 ? `From the ${from}.` : undefined,
      choices: ordered(['Very', 'Fairly', 'Not very'], strong, view, 1),
      takeaway: {label: 'They raise', value: `the top ${percent(width)}`},
      answer: `About the top ${percent(width)} of hands.`,
      picture: raisers ?? undefined,
    });
    const versus = equityAgainst(hand, theirs);
    const stands = versus >= 0.5 ? 0 : canHitBig ? 1 : 2;
    steps.push({
      question: 'And your hand against that?',
      choices: ordered(['Ahead', 'Can hit big', 'Just behind'], stands, view, 2),
      takeaway: {label: 'Your hand', value: ['is ahead', 'can hit big', 'is behind'][stands]},
      answer: '',
      cards: view.hole,
      picture: {kind: 'win', equity: versus, needed: null},
    });
    if (win?.needed && (callAmount >= view.seats[view.seat].stack || everyoneElseIsIn(view)))
      steps.push(enoughToCall(view, win, pot));
    else steps.push(turnAfterTheFlop(view));
  } else {
    const free = legal.callAmount === 0;
    const plays = share(yours.raise) + (free ? 0 : share(yours.stay));
    const picky = plays < 0.17 ? 0 : plays < 0.3 ? 1 : 2;
    const behind = view.seats.filter(
      (seat, i) => i !== view.seat && !seat.folded && !view.log.some((action) => action.seat === i),
    ).length;
    steps.push({
      question: free ? 'How picky are raises here?' : 'How picky should you be?',
      clue: behind ? `${behind === 1 ? 'One player' : `${behind} players`} still to act.` : 'You act last.',
      choices: ordered(['Very', 'Fairly', 'Not very'], picky, view, 1),
      takeaway: {label: free ? 'Worth a raise' : 'Worth playing', value: `the top ${percent(Math.max(0.01, plays))}`},
      answer: `${free ? 'Raise' : 'Play'} about the top ${percent(Math.max(0.01, plays))} of hands.`,
      // yours is not ringed yet: finding it is the next question
      picture: yours,
    });
    const paired = view.hole[0][0] === view.hole[1][0];
    const offers = strongNow(view.hole) ? 0 : canHitBig ? 1 : 2;
    steps.push({
      question: 'What is your hand good for?',
      choices: ordered(['Strong now', 'Can hit big', 'Not much'], offers, view, 2),
      takeaway: {label: 'Your hand', value: ['is strong now', 'can hit big', 'is weak'][offers]},
      answer: paired
        ? ['{+Already a big pair+}.', '{+A set wins a big pot+}.', ''][offers]
        : ['{+Makes big pairs+}.', '{+A flush can win a big pot+}.', '{-Seldom makes a strong hand-}.'][offers],
      cards: view.hole,
      picture: {...yours, hand},
    });
  }

  return {
    best: best.action,
    options: ranked,
    isCloseCall: ranked
      .slice(1)
      .some((o) => o.frequency > 0.05 && o.expectedValue >= best!.expectedValue - closeCall(pot)),
    why: inDollars(solved.reason),
    pictures,
    details: solved.details.map(inDollars),
    steps,
    numbers: {equity, potOdds, foldChance: null, foldsNeeded: null, equityWhenCalled: null},
    exploit:
      raiser && theirs && reads ? exploitRaiser(ranked, hand, theirs, reads[raiser.seat], raiser.seat, pot) : null,
    source: solved.source,
  };
}

/** how balanced play splits every starting hand here, among the moves this seat has */
function yourRange(spot: PreflopSpot, free: boolean, canRaise: boolean): Picture & {kind: 'range'} {
  const play = strategyFor(spot.players, spot.hero, spot.stacks, spot.actions);
  const raises = canRaise && play.raiseTo > 0;
  const [raise, stay]: number[][] = [[], []];
  play.raise.forEach((raised, k) => {
    const stays = play.passive[k] + (free ? play.fold[k] : 0);
    const total = (raises ? raised : 0) + stays + (free ? 0 : play.fold[k]);
    raise.push(raises && total ? raised / total : 0);
    stay.push(total ? stays / total : 0);
  });
  return {kind: 'range', whose: 'you', raise, stay, hand: null};
}

const ranksOf = (hole: readonly Card[]) =>
  hole.map((card) => RANKS.indexOf(card[0] as never)).sort((a, b) => b - a) as [high: number, low: number];
const [TEN, JACK, QUEEN] = ['T', 'J', 'Q'].map((rank) => RANKS.indexOf(rank as never));
/** a pair of nines or better, or two cards ten or higher: often the best hand before any card comes */
function strongNow(hole: readonly Card[]): boolean {
  const [high, low] = ranksOf(hole);
  return low >= TEN || (high === low && low >= TEN - 1);
}
/** what wins a big pot when it comes: a set, a high flush, or suited cards close together */
function hitsBig(hole: readonly Card[]): boolean {
  const [high, low] = ranksOf(hole);
  return high === low || (hole[0][1] === hole[1][1] && (high >= QUEEN || (high - low <= 2 && high <= JACK)));
}

/** nobody still in has chips to play on with: a call sees the cards out */
const everyoneElseIsIn = (view: PlayerView) =>
  view.seats.every((seat, i) => i === view.seat || seat.folded || seat.stack === 0);

/** acting last after the flop is worth a lot: who has put chips in on purpose, in the order they will act */
function turnAfterTheFlop(view: PlayerView): HintStep {
  const {players, button, seat: you} = view;
  const order = (seat: number) => (seat - button - 1 + players) % players;
  const others = new Set(
    view.log
      .filter(({type, seat}) => seat !== you && (type === 'raise' || type === 'call') && !view.seats[seat].folded)
      .map(({seat}) => seat),
  );
  const before = [...others].filter((seat) => order(seat) < order(you)).length;
  const place = before === 0 ? 0 : before === others.size ? 2 : 1;
  const labels = ['First', 'In between', 'Last'];
  return {
    question: 'Your turn after the flop?',
    choices: others.size > 1 ? ordered(labels, place, view, 3) : ordered(['First', 'Last'], place / 2, view, 3),
    takeaway: {label: 'After the flop you act', value: labels[place].toLowerCase()},
    answer: ['{-They see your move first-}: play fewer hands.', '', '{+You see their moves first+}: play more hands.'][
      place
    ],
  };
}

/** hands before a raising habit counts, and how far off typical it must be */
const FEWEST_HANDS = 15;
const NOTABLE = 1.5;

/** the better reply to someone who raises far more, or far less, than balanced play does */
function exploitRaiser(
  options: OptionValue[],
  hand: number,
  theirs: Float32Array,
  read: SeatRead | undefined,
  seat: number,
  pot: number,
): Exploit | null {
  if (!read || read.hands < FEWEST_HANDS) return null;
  const typical = read.usualRaises / read.hands;
  const ratio = (read.raisedHands + 10 * typical) / (read.hands + 10) / typical;
  if (ratio < NOTABLE && ratio > 1 / NOTABLE) return null;
  const shift = equityAgainst(hand, resized(theirs, ratio)) - equityAgainst(hand, theirs);
  // a rougher or finer range moves every way of staying in by about its change in equity, on the pot it plays for
  const against = options.map((option) => {
    const {action} = option;
    const plays = action.type === 'fold' ? 0 : action.type === 'raise' ? Math.min(2 * action.to, 3 * pot) : 1.5 * pot;
    return {...option, expectedValue: option.expectedValue + shift * plays};
  });
  const top = against.reduce((a, b) => (b.expectedValue > a.expectedValue ? b : a));
  const usual = against.find((option) => sameAction(option.action, options[0].action))!;
  const gain = top.expectedValue - usual.expectedValue;
  if (gain < 0.5) return null;
  return {
    action: top.action,
    seat,
    gain,
    seen: `raised ${read.raisedHands} of ${read.hands} hands`,
    lesson: ratio > 1 ? 'a loose raiser: your hand is worth more.' : 'a tight raiser: your hand is worth less.',
  };
}
/** the strongest `ratio` times as many hands as the range holds, in the order of raw strength */
function resized(range: Float32Array, ratio: number): Float32Array {
  let room = share(range) * ratio;
  const next = new Float32Array(169);
  for (const hand of STRONGEST_FIRST) {
    if (room <= 0) break;
    next[hand] = 1;
    room -= combos(hand) / 1326;
  }
  return next;
}
