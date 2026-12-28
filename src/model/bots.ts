/* The opponents. Before the flop a character plays the way people at a $1/$2 table do, by how good its cards look: many
   limps and calls, few raises. After it, each weighs its options with the solver the coach uses (weigh.ts),
   from its own seat's view, then leans the way its character does. Balanced players (all of them on Hard) don't lean.
   Pure. */
import {strength} from '../preflop/strategy.ts';
import type {OptionValue} from './advice.ts';
import {idOf} from './cards.ts';
import {BIG_BLIND, STACK, type Action} from './game.ts';
import type {Character, Difficulty} from './characters.ts';
import {roundToChips} from './chips.ts';
import {CLASS_OF, handIndex} from './hands.ts';
import {advisePreflopView} from './preflop.ts';
import {makeRandom} from './random.ts';
import {potNow, type PlayerView} from './view.ts';
import {weigh} from './weigh.ts';

export {castCharacters} from './characters.ts';

interface Style {
  /** shares of all hands, best first, at a table of nine: plays at all, raises first, re-raises */
  plays: number;
  raises: number;
  reraises: number;
  /** what it adds to an option's worth after the flop, in pots: a bet with a weak hand (bluff) or a good one (value) */
  fold: number;
  call: number;
  bluff: number;
  value: number;
  /** ...and to putting $200 in with less than a very strong hand */
  risk: number;
  /** how loosely it picks among options it thinks are close, in pots */
  whim: number;
}
/** together at a table they play about 37% of hands and raise about 7%, as live $1/$2 players do (tools/simulate.mjs) */
const STYLES: Record<Exclude<Character, 'balanced'>, Style> = {
  caller: {
    plays: 0.52,
    raises: 0.03,
    reraises: 0.01,
    fold: -0.18,
    call: 0.05,
    bluff: -0.2,
    value: 0.03,
    risk: -0.32,
    whim: 0.03,
  },
  tight: {
    plays: 0.16,
    raises: 0.05,
    reraises: 0.013,
    fold: 0.05,
    call: 0,
    bluff: -0.12,
    value: -0.05,
    risk: -0.4,
    whim: 0.02,
  },
  wild: {
    plays: 0.5,
    raises: 0.25,
    reraises: 0.07,
    fold: -0.05,
    call: 0,
    bluff: 0.02,
    value: 0.05,
    risk: -0.12,
    whim: 0.05,
  },
  loose: {
    plays: 0.5,
    raises: 0.09,
    reraises: 0.02,
    fold: -0.16,
    call: 0.03,
    bluff: -0.01,
    value: 0.02,
    risk: -0.2,
    whim: 0.06,
  },
};
/** everyone plays more hands with fewer at the table, and on Easy */
const MORE_HANDS: Record<number, number> = {2: 4.5, 3: 2.6, 4: 1.9, 5: 1.55, 6: 1.3, 7: 1.2, 8: 1.1, 9: 1};
const MORE_HANDS_ON_EASY = 1.35;
/** habits after the flop are plainer on Easy */
const LEAN_ON_EASY = 1.6;
/** people judge cards by feel: how far off, as a share of all hands */
const MISJUDGE = 0.05;
/** of the hands someone plays, the share that calls a normal raise ($10), and the hands no one folds (aces and kings) */
const CALLS_RAISE = 0.65;
const NORMAL_RAISE = 5 * BIG_BLIND;
const NEVER_FOLDS = 0.009;
/** some players like to open bigger than the normal raise: half the time, this many times as much */
const BIG_OPENS: Partial<Record<Character, number>> = {wild: 1.5, loose: 1.25};

/** solver passes for a bot: rougher than the coach, and quick */
const BOT_ITERATIONS = {flop: 40, turn: 16, river: 80};
/** options balanced play picks less often than this are noise */
const LEAST_FREQUENCY = 0.03;

export function botAction(view: PlayerView, character: Character, difficulty: Difficulty, seed: number): Action {
  const {street} = view;
  const weighed = street === 'preflop' ? null : weigh(view, {iterations: BOT_ITERATIONS[street]});
  const {options} = weighed ?? advisePreflopView(view);
  const random = makeRandom(seed ^ (view.seat * 7919 + view.log.length * 104729));
  if (character === 'balanced' || difficulty === 'hard')
    return pick(
      options.map((o) => (o.frequency >= LEAST_FREQUENCY ? o.frequency : 0)),
      options,
      random(),
    );
  if (!weighed) return playCards(view, character, difficulty, options, random);
  const style = STYLES[character];
  const lean = difficulty === 'easy' ? LEAN_ON_EASY : 1;
  const pot = potNow(view);
  // from a hand that is behind to one that is well ahead
  const equity = weighed.equity ?? 0.5;
  const good = between(equity, 0.35, 0.7);
  const bet = style.bluff + (style.value - style.bluff) * good;
  const adds = {fold: style.fold, check: 0, call: style.call, raise: bet};
  // real money scares people: the more an option puts in, from $30 to a full buy-in, the better the hand it takes
  const scared = style.risk * (1 - between(equity, 0.6, 0.85));
  const cost = (action: Action) =>
    action.type === 'raise'
      ? action.to - view.seats[view.seat].bet
      : action.type === 'call'
        ? view.legal.callAmount
        : 0;
  const liking = options.map(
    ({action, expectedValue}) =>
      expectedValue / pot + lean * adds[action.type] + scared * between(cost(action), 0.15 * STACK, STACK),
  );
  const top = Math.max(...liking);
  return pick(
    liking.map((value) => Math.exp((value - top) / (lean * style.whim))),
    options,
    random(),
  );
}

/** 0 up to `low`, 1 from `high` on */
const between = (x: number, low: number, high: number) => Math.max(0, Math.min(1, (x - low) / (high - low)));

/** before the flop: raise the best hands, limp or call with the playable ones, whatever the seat */
function playCards(
  view: PlayerView,
  character: Exclude<Character, 'balanced'>,
  difficulty: Difficulty,
  options: OptionValue[],
  random: () => number,
): Action {
  const style = STYLES[character];
  const more = MORE_HANDS[view.players] * (difficulty === 'easy' ? MORE_HANDS_ON_EASY : 1);
  const widen = (share: number) => 1 - (1 - share) ** more;
  // 0 for the best hand to 1 for the worst; nobody misjudges aces
  const place = 1 - strength[CLASS_OF[handIndex(idOf(view.hole[0]), idOf(view.hole[1]))]];
  const looks = place < NEVER_FOLDS ? 0 : place + (random() - random()) * MISJUDGE * Math.min(1, place * 5);
  const {canCheck, callAmount} = view.legal;
  const raise = options.find((option) => option.action.type === 'raise')?.action;
  const stay: Action = {type: canCheck ? 'check' : 'call'};
  if (view.toMatch <= BIG_BLIND) {
    if (raise?.type === 'raise' && looks < widen(style.raises)) {
      const bigger = view.players > 2 && random() < 0.5 ? (BIG_OPENS[character] ?? 1) : 1;
      return bigger > 1 ? {type: 'raise', to: Math.min(view.legal.raise!.max, roundToChips(raise.to * bigger))} : raise;
    }
    return canCheck || looks < widen(style.plays) ? stay : {type: 'fold'};
  }
  // a bigger price needs a better hand
  const price = Math.min(1.4, NORMAL_RAISE / callAmount);
  if (raise && looks < Math.max(NEVER_FOLDS, widen(style.reraises) * Math.min(1, price * 1.5))) return raise;
  return looks < Math.max(NEVER_FOLDS, CALLS_RAISE * widen(style.plays) * price) ? stay : {type: 'fold'};
}
function pick(weights: number[], options: OptionValue[], roll: number): Action {
  const total = weights.reduce((sum, w) => sum + w, 0);
  let left = roll * total;
  for (let i = 0; i < options.length; i++) {
    left -= weights[i];
    if (left < 0) return options[i].action;
  }
  return options[0].action;
}
