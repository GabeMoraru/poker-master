/* All in or fold: what moving all in is worth to each hand when the stacks are too short for anything else. Both sides
   settle on their best play against each other, so it is solved for these very stacks. Assumes at most one caller. */
import {equityOf, HANDS} from './equity.ts';
import type {Situation} from './spot.ts';

/** with this many big blinds or fewer */
export const ALL_IN_OR_FOLD = 12;
/** more passes change the ranges by less than 0.2% of hands */
const PASSES = 50;

const isPair = (k: number) => k % 13 === Math.floor(k / 13);
const isSuited = (k: number) => k % 13 > Math.floor(k / 13);
/** how many ways `b` can be dealt once `a` is */
function waysBeside(a: number, b: number): number {
  const [a1, a2] = [Math.floor(a / 13), a % 13];
  const [b1, b2] = [Math.floor(b / 13), b % 13];
  const left = (rank: number) => 4 - (rank === a1 ? 1 : 0) - (rank === a2 ? 1 : 0);
  if (isPair(b)) return (left(b1) * (left(b1) - 1)) / 2;
  const shared = [b1, b2].filter((rank) => rank === a1 || rank === a2);
  // suits of `b` still whole, when suited: a card of `a` takes away its own
  const sameHand = shared.length === 2 && !isPair(a);
  const suited = 4 - (sameHand && isSuited(a) ? 1 : shared.length * (isPair(a) ? 2 : 1));
  return isSuited(b) ? suited : left(b1) * left(b2) - suited;
}

let tables: {ways: Float32Array; wins: Float32Array} | undefined;
/** for each pair of hands: the ways the second can be dealt, and those times how often the first wins */
function pairs() {
  if (tables) return tables;
  const ways = new Float32Array(HANDS * HANDS);
  const wins = new Float32Array(HANDS * HANDS);
  for (let a = 0; a < HANDS; a++)
    for (let b = 0; b < HANDS; b++) {
      ways[a * HANDS + b] = waysBeside(a, b);
      wins[a * HANDS + b] = ways[a * HANDS + b] * equityOf(a, b);
    }
  return (tables = {ways, wins});
}

/** what all in is worth to each hand, in big blinds compared with folding; `others` with the hands each can have */
export function allInOrFold(
  s: Situation,
  stacks: number[],
  others: {seat: number; range: Float32Array}[],
): Float32Array {
  const {ways, wins} = pairs();
  const mine = s.bets[s.seat];
  const goes = new Float32Array(HANDS).fill(0.5);
  const rivals = others.map(({seat, range}) => {
    const stake = Math.min(stacks[s.seat], stacks[seat]);
    const pot = s.pot - mine - s.bets[seat] + 2 * stake;
    return {range, pot, toCall: stake - s.bets[seat], stake: stake - mine, calls: new Float32Array(HANDS).fill(0.3)};
  });
  const worth = new Float32Array(HANDS);
  for (let pass = 1; pass <= PASSES; pass++) {
    const step = 2 / (pass + 1);
    for (const {pot, toCall, calls} of rivals)
      for (let k = 0; k < HANDS; k++) {
        let [met, won] = [0, 0];
        for (let a = 0; a < HANDS; a++) {
          met += goes[a] * ways[k * HANDS + a];
          won += goes[a] * wins[k * HANDS + a];
        }
        calls[k] += step * ((won * pot > toCall * met ? 1 : 0) - calls[k]);
      }
    for (let k = 0; k < HANDS; k++) {
      let [value, nobodyYet] = [0, 1];
      for (const {range, pot, stake, calls} of rivals) {
        let [dealt, called, won] = [0, 0, 0];
        for (let b = 0; b < HANDS; b++) {
          const held = range[b] * ways[k * HANDS + b];
          dealt += held;
          called += held * calls[b];
          won += range[b] * calls[b] * wins[k * HANDS + b];
        }
        if (!dealt) continue;
        value += (nobodyYet * (won * pot - called * stake)) / dealt;
        nobodyYet *= 1 - called / dealt;
      }
      worth[k] = value + nobodyYet * s.pot;
      goes[k] += step * ((worth[k] > 0 ? 1 : 0) - goes[k]);
    }
  }
  return worth;
}
