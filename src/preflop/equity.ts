/* The 169 starting hands against each other: how often each wins with everyone all in before the flop. */
import {EQUITY} from './data.ts';

export const HANDS = 169;
export const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const equityBytes = bytes(EQUITY);

export const combos = (hand: number) => {
  const row = Math.floor(hand / 13);
  return row === hand % 13 ? 6 : hand % 13 > row ? 4 : 12;
};

/** all-in equity of one hand class against another */
export function equityOf(a: number, b: number): number {
  if (a === b) return 0.5;
  return a > b ? equityBytes[(a * (a - 1)) / 2 + b] / 255 : 1 - equityBytes[(b * (b - 1)) / 2 + a] / 255;
}

/** all-in equity against a weighted range */
export function equityAgainst(hand: number, range: Float32Array): number {
  let won = 0;
  let total = 0;
  for (let k = 0; k < HANDS; k++) {
    const weight = range[k] * combos(k);
    won += weight * equityOf(hand, k);
    total += weight;
  }
  return total ? won / total : 0.5;
}

/** all-in equity against several ranges at once, from the odds against each; within about 3 points of dealing it out */
export function equityAgainstAll(hand: number, ranges: Float32Array[]): number {
  return 1 / (1 + ranges.reduce((odds, range) => odds + 1 / equityAgainst(hand, range) - 1, 0));
}
