/* The opponents. Each weighs its options with the coach's own engine from its own seat's view, then leans the way its
   character does: a caller calls too much, a tight player folds too much. Hard bots don't lean. Pure. */
import type {OptionValue} from './advice.ts';
import {advise, potNow} from './coach.ts';
import type {Action} from './game.ts';
import {makeRandom, shuffled} from './random.ts';
import type {PlayerView} from './view.ts';

export type Difficulty = 'easy' | 'medium' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];

/** what a character adds to its idea of an option's worth, in pots */
interface Lean {
  fold: number;
  call: number;
  raise: number;
  /** how loosely it picks among options it thinks are close, in pots */
  whim: number;
}
export type Character = 'balanced' | 'caller' | 'tight' | 'wild' | 'loose';
const LEANS: Record<Exclude<Character, 'balanced'>, Lean> = {
  caller: {fold: -0.12, call: 0.05, raise: -0.12, whim: 0.03},
  tight: {fold: 0.1, call: 0, raise: -0.05, whim: 0.02},
  wild: {fold: -0.06, call: 0, raise: 0.14, whim: 0.05},
  loose: {fold: -0.09, call: 0.03, raise: 0.03, whim: 0.06},
};
const LEAN_STRENGTH: Record<Difficulty, number> = {easy: 2, medium: 1, hard: 0};

/** who sits where, kept for the whole game: the player finds out by watching */
export function castCharacters(players: number, difficulty: Difficulty, seed: number): Character[] {
  if (difficulty === 'hard') return Array.from({length: players}, () => 'balanced');
  const random = makeRandom(seed);
  const deck = shuffled(['caller', 'tight', 'wild', 'loose'] as const, random);
  return Array.from({length: players}, (_, seat) => (seat === 0 ? 'balanced' : deck[(seat - 1) % deck.length]));
}

/** solver passes for a bot: rougher than the coach, and quick */
const BOT_ITERATIONS = {preflop: undefined, flop: 40, turn: 16, river: 80};
/** options balanced play picks less often than this are noise */
const LEAST_FREQUENCY = 0.03;

export function botAction(view: PlayerView, character: Character, difficulty: Difficulty, seed: number): Action {
  const {options} = advise(view, undefined, {iterations: BOT_ITERATIONS[view.street]});
  const random = makeRandom(seed ^ (view.seat * 7919 + view.log.length * 104729));
  const strength = LEAN_STRENGTH[difficulty];
  if (character === 'balanced' || !strength)
    return pick(
      options.map((o) => (o.frequency >= LEAST_FREQUENCY ? o.frequency : 0)),
      options,
      random(),
    );
  const lean = LEANS[character];
  const pot = potNow(view);
  const liking = options.map(({action, expectedValue}) => {
    const {type} = action;
    return (
      expectedValue / pot +
      strength * (type === 'fold' ? lean.fold : type === 'raise' ? lean.raise : type === 'call' ? lean.call : 0)
    );
  });
  const top = Math.max(...liking);
  return pick(
    liking.map((value) => Math.exp((value - top) / (lean.whim * strength))),
    options,
    random(),
  );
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
