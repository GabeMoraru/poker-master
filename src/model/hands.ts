/* The 1,326 two-card hands as one list, weights over them, and how strong each is on a board. Pure. */
import {evaluate} from './evaluate.ts';

export const HAND_COUNT = 1326;
/** card ids of hand i: HIGH[i] > LOW[i] */
export const HIGH = new Uint8Array(HAND_COUNT);
export const LOW = new Uint8Array(HAND_COUNT);
/** 13x13 class of hand i: ranks ace to two, suited above the diagonal */
export const CLASS_OF = new Uint8Array(HAND_COUNT);
const INDEX = new Int16Array(52 * 52);
for (let high = 1, i = 0; high < 52; high++)
  for (let low = 0; low < high; low++, i++) {
    HIGH[i] = high;
    LOW[i] = low;
    INDEX[high * 52 + low] = INDEX[low * 52 + high] = i;
    const [a, b] = [12 - (high >> 2), 12 - (low >> 2)];
    CLASS_OF[i] = (high & 3) === (low & 3) ? a * 13 + b : b * 13 + a;
  }
export const handIndex = (a: number, b: number) => INDEX[a * 52 + b];

/** a weight for each of the 1,326 hands */
export type Weights = Float64Array;

/** weights by 13x13 class, spread over the hands */
export const fromClassWeights = (classes: ArrayLike<number>): Weights =>
  Float64Array.from({length: HAND_COUNT}, (_, i) => classes[CLASS_OF[i]]);

/** the hand holds one of these cards */
export const touches = (i: number, cards: readonly number[]) => cards.includes(HIGH[i]) || cards.includes(LOW[i]);

export const totalWeight = (weights: Weights) => weights.reduce((sum, w) => sum + w, 0);

/** chance that the hand beats each hand of `against` by the river: exact from the turn on, a spread of runouts before.
    Returns the average over `against`, null when nothing in it is possible. */
export function equityAgainst(hole: readonly number[], board: readonly number[], against: Weights): number | null {
  const dead = [...hole, ...board];
  const rest = Array.from({length: 52}, (_, card) => card).filter((card) => !dead.includes(card));
  const runouts: number[][] = [];
  if (board.length === 5) runouts.push([]);
  else if (board.length === 4) for (const card of rest) runouts.push([card]);
  else {
    const all: number[][] = [];
    for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) all.push([rest[i], rest[j]]);
    for (let k = 0, at = 3; k < 240; k++, at = (at + 379) % all.length) runouts.push(all[at]);
  }
  const hands: number[] = [];
  for (let i = 0; i < HAND_COUNT; i++) if (against[i] > 0 && !touches(i, dead)) hands.push(i);
  let won = 0;
  let met = 0;
  const cards = new Uint8Array(7);
  for (const runout of runouts) {
    cards.set(board, 2);
    cards.set(runout, 2 + board.length);
    cards[0] = hole[0];
    cards[1] = hole[1];
    const mine = evaluate(cards);
    for (const i of hands) {
      if (runout.includes(HIGH[i]) || runout.includes(LOW[i])) continue;
      cards[0] = HIGH[i];
      cards[1] = LOW[i];
      const theirs = evaluate(cards);
      met += against[i];
      won += against[i] * (mine > theirs ? 1 : mine === theirs ? 0.5 : 0);
    }
  }
  return met > 0 ? won / met : null;
}

const strengthCache = new Map<string, Float64Array>();
/** each hand's share of wins against a random hand on this board, 0..1 (0 for hands the board blocks) */
export function strengthsOn(board: readonly number[]): Float64Array {
  const key = board.join();
  const cached = strengthCache.get(key);
  if (cached) return cached;
  const rest = Array.from({length: 52}, (_, card) => card).filter((card) => !board.includes(card));
  const runouts: number[][] = [];
  if (board.length === 5) runouts.push([]);
  else if (board.length === 4) for (const card of rest) runouts.push([card]);
  else
    for (let k = 0; k < 60; k++)
      runouts.push([rest[(k * 7) % rest.length], rest[(k * 7 + 11 + (k % 5)) % rest.length]]);
  const sum = new Float64Array(HAND_COUNT);
  const runs = new Float64Array(HAND_COUNT);
  const cards = new Uint8Array(7);
  for (const runout of runouts) {
    const full = [...board, ...runout];
    cards.set(full, 2);
    const scored: [number, number][] = [];
    for (let i = 0; i < HAND_COUNT; i++) {
      if (touches(i, full)) continue;
      cards[0] = HIGH[i];
      cards[1] = LOW[i];
      scored.push([evaluate(cards), i]);
    }
    scored.sort((a, b) => a[0] - b[0]);
    for (let from = 0; from < scored.length;) {
      let to = from;
      while (to < scored.length && scored[to][0] === scored[from][0]) to++;
      for (let k = from; k < to; k++) {
        sum[scored[k][1]] += (from + to - 1) / 2 / (scored.length - 1);
        runs[scored[k][1]]++;
      }
      from = to;
    }
  }
  const strengths = sum.map((total, i) => (runs[i] ? total / runs[i] : 0));
  if (strengthCache.size > 12) strengthCache.clear();
  strengthCache.set(key, strengths);
  return strengths;
}
