/* Bridges the preflop strategy (src/preflop: amounts in big blinds, seats in acting order) to the game's view: the
   coach's advice in dollars with its hints, the hands each seat can hold, and the reply to a raiser's habits. Pure. */
import {advisePreflop, preflopRange, type PreflopSpot} from '../preflop/index.ts';
import {combos, equityAgainst, strategyFor} from '../preflop/strategy.ts';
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
import {dollars, percent, percentChoices} from './explain.ts';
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
/** the share of all hands at least this strong */
function topShare(hand: number): number {
  const upTo = STRONGEST_FIRST.slice(0, STRONGEST_FIRST.indexOf(hand) + 1);
  return upTo.reduce((sum, h) => sum + combos(h), 0) / 1326;
}
const share = (weights: ArrayLike<number>) =>
  Array.from(weights).reduce((sum, weight, hand) => sum + weight * combos(hand), 0) / 1326;

/** the strategy's words are in big blinds; the table's money is dollars */
const inDollars = (text: string) =>
  text
    .replace(/([\d.]+) big blinds/g, (_, blinds: string) => dollars(+blinds * BIG_BLIND))
    .replace(
      /costs ([\d.]+) to win ([\d.]+)/,
      (_, cost: string, pot: string) => `costs ${dollars(+cost * BIG_BLIND)} to win ${dollars(+pot * BIG_BLIND)}`,
    );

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

  const win: Picture | null = equity === null ? null : {kind: 'win', equity, needed: potOdds};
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

  // aces are 0.5% of all hands: never "the top 0%"
  const strength = Math.max(0.01, topShare(hand));
  const steps: HintStep[] = [];
  const behind = view.seats.filter(
    (seat, i) => i !== view.seat && !seat.folded && !view.log.some((action) => action.seat === i),
  ).length;
  if (raiser && theirs && equity !== null) {
    const width = Math.max(0.01, share(theirs));
    steps.push({
      question: raises.length > 1 ? 'What re-raises like that?' : 'What raises like that?',
      choices: percentChoices(width, view, 'Top '),
      takeaway: {label: 'They raise', value: `the top ${percent(width)}`},
      answer: `About the best ${percent(width)} of hands${width < 0.12 ? ': {-a tight range-}' : width > 0.35 ? ': {+a loose range+}' : ''}.`,
      picture: raisers ?? undefined,
    });
    steps.push({
      question: 'How often do you win?',
      choices: percentChoices(equity, view),
      takeaway: {label: 'You win', value: percent(equity)},
      answer: `Yours is in the top ${percent(strength)} of all hands, and wins about ${percent(equity)} against ${solved.rivals > 1 ? `the ${solved.rivals} players in` : 'theirs'}.`,
      cards: view.hole,
      picture: potOdds === null ? (win ?? undefined) : undefined,
    });
    if (potOdds !== null)
      steps.push({
        question: 'How often must you win?',
        clue: `It costs ${dollars(callAmount)} to win ${dollars(pot)}.`,
        choices: percentChoices(potOdds, view),
        takeaway: {label: 'To call, you need', value: percent(potOdds)},
        answer: `${dollars(callAmount)} to win ${dollars(pot)}: you need ${percent(potOdds)}. ${
          behind > 0
            ? 'Someone behind you can still raise, so you need a bit more.'
            : 'Acting last after the flop helps, acting first hurts.'
        }`,
        picture: win ?? undefined,
      });
  } else {
    const opens = share(yours.raise);
    const toAct = behind ? `${behind === 1 ? 'One player' : `${behind} players`} still to act.` : 'You act last.';
    steps.push({
      question: 'Which hands raise here?',
      clue: toAct,
      choices: opens < 0.005 ? undefined : percentChoices(opens, view, 'Top '),
      takeaway: {label: 'This seat raises', value: `the top ${percent(opens)}`},
      answer: `${toAct} Balanced play raises about the best ${percent(opens)} of hands from this seat.`,
      // yours is not ringed yet: finding it is the next question
      picture: yours,
    });
    steps.push({
      question: 'How good is your hand?',
      choices: percentChoices(strength, view, 'Top '),
      takeaway: {label: 'Your hand', value: `in the top ${percent(strength)}`},
      answer: `In the top ${percent(strength)} of all hands. ${suitedness(view.hole)}`,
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
    details: [`${solved.label}.`, ...solved.details.map(inDollars)],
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

function suitedness(hole: readonly Card[]): string {
  const [a, b] = hole.map((card) => RANKS.indexOf(card[0] as never));
  if (a === b) return 'A pair can win unimproved, or hit a set one flop in eight.';
  const suited = hole[0][1] === hole[1][1];
  const gap = Math.abs(a - b);
  const close = gap <= 3 && Math.max(a, b) >= 5;
  return suited && close
    ? 'Suited and close together: {+it plays better than it looks+}.'
    : suited
      ? 'Being suited adds a few flushes.'
      : close
        ? 'Not suited, so mostly straights and pairs.'
        : 'Neither suited nor close together: {-it mostly makes one pair-}.';
}

/** hands before a raising habit counts, and how far off typical it must be */
const FEWEST_HANDS = 15;
const NOTABLE = 1.5;
/** how often a balanced player raises before the flop, by table size (measured: tools/simulate.mjs) */
export const TYPICAL_RAISES: Record<number, number> = {2: 0.5, 6: 0.13, 9: 0.1};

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
  const typical = TYPICAL_RAISES[read.players];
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
  const seen = `raised ${read.raisedHands} of ${read.hands} hands`;
  return {
    action: top.action,
    seat,
    gain,
    text: `${seen}: ${ratio > 1 ? 'that is a loose raiser, so your hand is worth more' : 'that is a tight raiser, so your hand is worth less'}.`,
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
