/* What hands each player can hold, from the actions everyone saw: preflop ranges from the preflop strategy, then
   narrowed street by street, by the solver when two players saw the street and by hand strength when more did. A model
   of balanced players, the same for every seat (nobody's hidden cards are read). Pure, with a small cache. */
import {idOf} from './cards.ts';
import {BIG_BLIND, BOARD_SIZE, STREETS, type LoggedAction, type Street} from './game.ts';
import {HAND_COUNT, HIGH, LOW, strengthsOn, touches, type Weights} from './hands.ts';
import {preflopWeights} from './preflop.ts';
import {Solver, type Range, type SolverAction} from './solver.ts';
import type {PlayerView} from './view.ts';

/** a share of every hand survives each action: people do odd things, and no one can be sure what you hold. With less, a
    hopeless hand looks like a good bluff because the few hands you are left with are nearly all strong. */
const SURPRISE = 0.05;
/** hands below this share of the likeliest are left out of a solve */
const TRIM = 0.03;

/** the betting everyone saw, and the board it happened on */
export type PublicHand = Pick<PlayerView, 'players' | 'button' | 'log' | 'board' | 'seats'>;

/** seats in the order they act after the flop */
export const postflopOrder = (hand: Pick<PublicHand, 'players' | 'button'>) =>
  Array.from({length: hand.players}, (_, i) => (hand.button + 1 + i) % hand.players);

/** seats still in at the start of a street */
export function seatsAt(hand: PublicHand, street: Street): number[] {
  const before = STREETS.slice(0, STREETS.indexOf(street));
  const folded = new Set(hand.log.filter((a) => a.type === 'fold' && before.includes(a.street)).map((a) => a.seat));
  return postflopOrder(hand).filter((seat) => !folded.has(seat));
}
/** what each seat had put in before a street began */
function putInBefore(hand: PublicHand, street: Street): number[] {
  const at = STREETS.indexOf(street);
  const put = hand.seats.map((seat) => seat.total);
  for (const action of hand.log) if (STREETS.indexOf(action.street) >= at) put[action.seat] -= action.added;
  // an uncalled bet that went back is in the log but not in the totals; it never matters before the street it was on
  return put;
}
export const startingStack = (hand: PublicHand, seat: number) => hand.seats[seat].stack + hand.seats[seat].total;

export interface StreetSpot {
  /** [out of position, in position] */
  pair: [number, number];
  pot: number;
  /** the shorter of the two stacks as the street began */
  stack: number;
  history: SolverAction[];
}
/** a street two players started, as the solver wants it; null when more did, or no one could bet */
export function headsUpSpot(hand: PublicHand, street: Street): StreetSpot | null {
  const seats = seatsAt(hand, street);
  if (seats.length !== 2) return null;
  const pair = seats as [number, number];
  const put = putInBefore(hand, street);
  const stack = Math.min(...pair.map((seat) => startingStack(hand, seat) - put[seat]));
  if (stack <= 0) return null;
  const history = hand.log
    .filter((action) => action.street === street)
    .map(({type, to}): SolverAction => ({type, to: Math.min(to, stack)}));
  return {pair, pot: put.reduce((sum, amount) => sum + amount, 0), stack, history};
}

const cache = new Map<string, Weights[]>();
function remember(key: string, make: () => Weights[]): Weights[] {
  let ranges = cache.get(key);
  if (!ranges) {
    ranges = make();
    if (cache.size > 24) cache.delete(cache.keys().next().value!);
    cache.set(key, ranges);
  }
  return ranges;
}
const keyOf = (hand: PublicHand, streets: readonly Street[], boardSize: number) =>
  [
    hand.players,
    hand.button,
    hand.seats.map((_, seat) => startingStack(hand, seat)).join(','),
    hand.board.slice(0, boardSize).join(''),
    ...hand.log.filter((a) => streets.includes(a.street)).map((a) => `${a.seat}${a.type[0]}${a.to}`),
  ].join('|');

/** each seat's possible hands as a street begins (seats that folded keep their last ones) */
export function rangesAtStart(hand: PublicHand, street: Street): Weights[] {
  const at = STREETS.indexOf(street);
  const past = STREETS.slice(0, at);
  return remember(keyOf(hand, past, BOARD_SIZE[street]), () => {
    const board = hand.board.slice(0, BOARD_SIZE[street]).map(idOf);
    const previous =
      street === 'flop' ? hand.seats.map((_, seat) => preflopWeights(hand, seat)) : rangesAfter(hand, past[at - 1]);
    return previous.map((weights) => weights.map((w, i) => (w && touches(i, board) ? 0 : w)));
  });
}

function rangesAfter(hand: PublicHand, street: Street): Weights[] {
  const spot = headsUpSpot(hand, street);
  const start = rangesAtStart(hand, street);
  const actions = hand.log.filter((action) => action.street === street);
  if (!actions.length) return start;
  if (!spot) return narrowByStrength(hand, street, start);
  const solver = new Solver({
    board: hand.board.slice(0, BOARD_SIZE[street]).map(idOf),
    ranges: [toRange(start[spot.pair[0]]), toRange(start[spot.pair[1]])],
    pot: spot.pot,
    stack: spot.stack,
    history: spot.history,
    minBet: Math.min(BIG_BLIND, spot.stack),
    iterations: street === 'turn' ? 30 : 60,
  });
  const after = solver.rangesAfter();
  const ranges = [...start];
  spot.pair.forEach((seat, player) => {
    const before = solver.spec.ranges[player];
    const next = new Float64Array(HAND_COUNT);
    after[player].weights.forEach((weight, i) => {
      const at = indexIn(before, i);
      next[at] = weight + SURPRISE * before.weights[i];
    });
    ranges[seat] = next;
  });
  return ranges;
}

/** several players: each action keeps the hands that make it, by how strong they are in the player's own range */
export function narrowByStrength(hand: PublicHand, street: Street, start: Weights[]): Weights[] {
  const board = hand.board.slice(0, BOARD_SIZE[street]).map(idOf);
  const strengths = strengthsOn(board);
  const ranges = [...start];
  let bets = 0;
  for (const action of hand.log.filter((a) => a.street === street)) {
    if (action.type === 'fold') continue;
    const weights = ranges[action.seat];
    const rank = percentiles(weights, strengths);
    ranges[action.seat] = weights.map((w, i) => (w ? w * keepShare(action, rank[i], bets, street) : 0));
    if (action.type === 'raise') bets++;
  }
  return ranges;
}
/** how often a hand this high in its range (0 worst, 1 best) takes the action */
function keepShare(action: LoggedAction, rank: number, bets: number, street: Street): number {
  // draws and bluffs: part of the lower half bets too, less often into several players and on the river
  const bluffs = rank < 0.45 ? (street === 'river' ? 0.12 : 0.2) : 0;
  const share =
    action.type === 'raise'
      ? bets
        ? ramp(rank, 0.8, 0.95) + bluffs / 2
        : ramp(rank, 0.6, 0.9) + bluffs
      : action.type === 'call'
        ? ramp(rank, 0.3 + 0.15 * bets, 0.6 + 0.12 * bets) * (1 - 0.5 * ramp(rank, 0.9, 1))
        : 1 - 0.6 * ramp(rank, 0.6, 0.9);
  return SURPRISE + (1 - SURPRISE) * share;
}
const ramp = (x: number, from: number, to: number) => Math.max(0, Math.min(1, (x - from) / (to - from)));

/** each hand's place in a range by strength, 0 worst to 1 best */
export function percentiles(weights: Weights, strengths: Float64Array): Float64Array {
  const order = Array.from({length: HAND_COUNT}, (_, i) => i).filter((i) => weights[i] > 0);
  order.sort((a, b) => strengths[a] - strengths[b]);
  const total = order.reduce((sum, i) => sum + weights[i], 0);
  const ranks = new Float64Array(HAND_COUNT);
  let below = 0;
  for (const i of order) {
    ranks[i] = (below + weights[i] / 2) / total;
    below += weights[i];
  }
  return ranks;
}

/** the best hand among several opponents, as one range: each hand's chance to be held and be the best of them */
export function strongestOf(ranges: Weights[], strengths: Float64Array): Weights {
  if (ranges.length === 1) return ranges[0];
  const totals = ranges.map((weights) => weights.reduce((sum, w) => sum + w, 0));
  const order = Array.from({length: HAND_COUNT}, (_, i) => i).filter((i) => ranges.some((weights) => weights[i] > 0));
  order.sort((a, b) => strengths[a] - strengths[b]);
  const below = ranges.map(() => 0);
  const result = new Float64Array(HAND_COUNT);
  for (const i of order) {
    ranges.forEach((weights, k) => {
      const others = below.reduce((product, share, j) => (j === k ? product : product * share), 1);
      result[i] += (weights[i] / totals[k]) * others;
    });
    ranges.forEach((weights, k) => (below[k] += weights[i] / totals[k]));
  }
  return result;
}

/** the hands worth solving with; `keep` stays whatever its weight */
export function toRange(weights: Weights, keep = -1): Range {
  const most = weights.reduce((a, b) => Math.max(a, b), 0);
  const cards: number[] = [];
  const kept: number[] = [];
  for (let i = 0; i < HAND_COUNT; i++) {
    const enough = weights[i] > TRIM * most;
    if (!enough && i !== keep) continue;
    cards.push(HIGH[i], LOW[i]);
    kept.push(enough ? weights[i] / most : 1e-4);
  }
  return {cards: Uint8Array.from(cards), weights: Float64Array.from(kept)};
}
const indexIn = (range: Range, i: number) => {
  const [high, low] = [range.cards[2 * i], range.cards[2 * i + 1]];
  return (high * (high - 1)) / 2 + low;
};
