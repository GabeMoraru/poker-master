/* A heads-up solver for one street of betting (CFR+ with quadratic averaging, whole ranges at once). Seat 0 acts first,
   seat 1 is in position. The river and the turn are played out in full, the turn over every river card. The flop ends
   in a value for each hand from its equity (realize.ts). Values are dollars; ranges list pairs of card ids.
   Hands that play the same are solved as one class: a suit too rare on the board for a flush is no suit at all, so
   A♠K♥ and A♣K♦ are one hand on most turns. A card of such a suit is a "slot" shared by the suits' live cards, and
   what one hand blocks of another is worked out from the slots' shares. */
import {roundToChips} from './chips.ts';
import {evaluate} from './evaluate.ts';
import {realizedShare} from './realize.ts';

export interface Range {
  /** two card ids per hand */
  cards: Uint8Array;
  weights: Float64Array;
}
export const rangeSize = (range: Range) => range.weights.length;

export type SolverActionType = 'fold' | 'check' | 'call' | 'raise';
export interface SolverAction {
  type: SolverActionType;
  /** the player's total on this street after it */
  to: number;
}

export interface SolveSpec {
  board: readonly number[];
  ranges: [Range, Range];
  /** in the middle when the street began */
  pot: number;
  /** what the shorter of the two could still put in when the street began */
  stack: number;
  /** what has happened on this street: the tree holds exactly these sizes */
  history: readonly SolverAction[];
  /** start mid-street, at a decision, with ranges that already account for the betting so far (then no history) */
  from?: {player: 0 | 1; put: [number, number]; lastRaise: number; raises: number};
  /** a size to weigh at the decision asked about, next to the usual ones */
  alsoTo?: number;
  /** one of the two stands for several players: a weak hand gets no more than its equity (someone will call its bluffs) */
  crowd?: boolean;
  /** the least a first bet may be */
  minBet: number;
  iterations?: number;
}

interface DecisionNode {
  kind: 'decision';
  player: 0 | 1;
  put: [number, number];
  actions: SolverAction[];
  children: Node[];
  regrets: Float64Array;
  strategySum: Float64Array;
  /** scratch: the current strategy, action by action */
  strategy: Float64Array;
  reach: Float64Array;
  values: Float64Array;
}
interface FoldNode {
  kind: 'fold';
  frame: Frame;
  folder: 0 | 1;
  put: [number, number];
  values: Float64Array;
}
interface ShowdownNode {
  kind: 'showdown';
  put: [number, number];
  ranks: Ranks;
  values: Float64Array;
}
/** the flop's betting is over (or the money is in before the river) */
interface EquityNode {
  kind: 'equity';
  put: [number, number];
  values: Float64Array;
}
interface RiverNode {
  kind: 'river';
  children: {node: Node; slot: number; live: number}[];
  reach: Float64Array;
  otherReach: Float64Array;
  values: Float64Array;
}
type Node = DecisionNode | FoldNode | ShowdownNode | EquityNode | RiverNode;

/** what a board does to the hands on it */
interface Frame {
  /** by slot: the chance that a hand holding one card of the slot holds one certain card of it */
  cardShare: Float64Array;
  /** by player and class: the chance that two hands of the class are the very same cards */
  twinShare: [Float64Array, Float64Array];
}
/** a full board: both ranges ordered by strength */
interface Ranks extends Frame {
  order: [Int32Array, Int32Array];
  scores: [Int32Array, Int32Array];
}
/** a player's hands, merged into classes that play the same */
interface Classes {
  /** two slots per class */
  slots: Uint8Array;
  /** one real hand of the class: two card ids per class */
  sample: Uint8Array;
  weights: Float64Array;
  /** names the class, the same for both players */
  keys: Int32Array;
  /** live card pairs in its two slots */
  combos: Float64Array;
  /** the class of each hand in the range */
  of: Int32Array;
}

const BET_FRACTIONS = {
  flop: {asked: [0.33, 0.55, 0.8], other: [0.33, 0.75]},
  turn: {asked: [0.33, 0.75, 1.25], other: [0.66]},
  river: {asked: [0.33, 0.75, 1.25], other: [0.75]},
  /** the river inside a turn solve */
  riverAhead: {asked: [], other: [0.75]},
} as const;
const RAISE_FRACTION = 0.5;
const ASKED_RAISE_FRACTIONS = [0.4, 0.75];
/** bets and raises on one street; after one fewer, the next is all in */
const MOST_RAISES = 3;
/** ...on the river inside a turn solve, and on turn lines that did not happen */
const MOST_RAISES_AHEAD = 1;
const MOST_RAISES_OFF_PATH = 2;
/** a bet that leaves less than this share of the stack behind goes all in */
const COMMITTED_SHARE = 0.67;
/** all in is weighed as a bet of its own up to this many pots */
const ALL_IN_POTS = 2.2;
const RUNOUTS_PER_FLOP = 144;
/** ...and with very wide ranges, where each hand meets many others anyway, or for a rough solve (a bot's) */
const FEWER_RUNOUTS = 80;
const WIDE_PAIRS = 250_000;
const ROUGH_ITERATIONS = 60;

/** how much each trait of a runout counts when picking an even sample: its two cards, its suits, its ranks */
const TRAIT_WEIGHTS = [1, 1, 4, 0.1];
/** a sample of turn and river cards that has each card, each pair of suits and each pair of ranks about as often as all
    of them do, or some draws would come in too often. Always the same for a board. */
function evenRunouts(all: number[][], count: number): number[][] {
  const traits = all.map(([a, b]) => {
    // b is the higher card, so its rank is never the lower
    const suits = [a & 3, b & 3].sort((x, y) => x - y);
    return [a, b, 52 + 4 * suits[0] + suits[1], 68 + 13 * (a >> 2) + (b >> 2)];
  });
  const share = new Float64Array(68 + 13 * 13);
  for (const runout of traits) for (const trait of runout) share[trait] += 1 / all.length;
  const seen = new Float64Array(share.length);
  const picked = new Set<number>();
  while (picked.size < count) {
    let best = -1;
    let least = Infinity;
    // a stride prime to their number, so that equals are not taken in card order
    for (let k = 0, at = 7; k < all.length; k++, at = (at + 379) % all.length) {
      if (picked.has(at)) continue;
      let excess = 0;
      for (let i = 0; i < 4; i++) {
        const trait = traits[at][i];
        excess += TRAIT_WEIGHTS[i] * (seen[trait] / share[trait] - picked.size);
      }
      if (excess < least - 1e-9) [least, best] = [excess, at];
    }
    picked.add(best);
    for (const trait of traits[best]) seen[trait]++;
  }
  return [...picked].map((at) => all[at]);
}
const averageOf = (node: DecisionNode, size: number, action: number, hand: number) => {
  const count = node.actions.length;
  let sum = 0;
  for (let a = 0; a < count; a++) sum += node.strategySum[a * size + hand];
  return sum > 0 ? node.strategySum[action * size + hand] / sum : 1 / count;
};

export interface Decision {
  player: 0 | 1;
  actions: SolverAction[];
  /** chance of each action: action * classes + class (Solver.classOf) */
  strategy: Float64Array;
  /** dollars from now on compared with folding, laid out the same way */
  values: Float64Array;
  /** by hand of the range: weights after everything done on this street */
  opponentWeights: Float64Array;
  ownWeights: Float64Array;
  /** for each of the asker's bets and raises: how often each hand of the opponent's range folds to it (else null) */
  opponentFolds: (Float64Array | null)[];
}
/** bends an opponent's strategy: multiplies its folds, and its bets and raises */
export interface Tendency {
  folds: number;
  raises: number;
}

export class Solver {
  readonly spec: SolveSpec;
  private readonly classes: [Classes, Classes];
  private readonly sizes: [number, number];
  private readonly frame: Frame;
  /** index of the same class in the other range, or -1 */
  private readonly twin: [Int32Array, Int32Array];
  private readonly root: Node;
  /** flop and all-in-on-the-turn equities, seat 0's class by seat 1's, times the chance that both can be held at once */
  private equity: Float32Array | null = null;
  /** by player and class: how much the cards to come decide (realize.ts) */
  private swing: [Float64Array, Float64Array] | null = null;
  private readonly slotSums = new Float64Array(52);
  private readonly tieSums = new Float64Array(52);
  private readonly blocked: Float64Array;

  constructor(spec: SolveSpec) {
    if (spec.board.length < 3 || spec.board.length > 5) throw new Error(`Solver: ${spec.board.length} board cards`);
    if (!rangeSize(spec.ranges[0]) || !rangeSize(spec.ranges[1])) throw new Error('Solver: an empty range');
    this.spec = spec;
    this.classes = [classesOf(spec.ranges[0], spec.board), classesOf(spec.ranges[1], spec.board)];
    this.sizes = [this.classes[0].weights.length, this.classes[1].weights.length];
    this.blocked = new Float64Array(Math.max(...this.sizes));
    this.twin = [this.twins(0), this.twins(1)];
    this.frame = this.frameOf(spec.board);
    const ranks = spec.board.length === 5 ? this.rankBoth(spec.board, this.frame) : null;
    const start = spec.from ?? {player: 0, put: [0, 0] as [number, number], lastRaise: spec.minBet, raises: 0};
    this.root = this.decision(start.player, start.put, start.lastRaise, start.raises, 0, ranks, false);
    this.run(spec.iterations ?? {3: 120, 4: 60, 5: 250}[spec.board.length as 3 | 4 | 5]);
  }

  // ---- the tree

  private twins(player: 0 | 1): Int32Array {
    const theirs = this.classes[1 - player];
    const byKey = new Map<number, number>();
    theirs.keys.forEach((key, i) => byKey.set(key, i));
    return this.classes[player].keys.map((key) => byKey.get(key) ?? -1);
  }

  /** `river`: the slot and live cards of a river dealt on top of the street's board */
  private frameOf(board: readonly number[], river?: {slot: number; live: number}): Frame {
    const live = liveCards(board);
    if (river) live[river.slot] = river.live - 1;
    return {
      cardShare: live.map((count) => (count > 0 ? 1 / count : 0)),
      twinShare: this.classes.map(({combos, slots}) =>
        combos.map(
          (count, i) => 1 / Math.max(1, count * (river ? 1 - heldShare(slots, i, river.slot, river.live) : 1)),
        ),
      ) as [Float64Array, Float64Array],
    };
  }

  private rankBoth(board: readonly number[], frame: Frame): Ranks {
    const hand = new Uint8Array(7);
    hand.set(board, 2);
    const [first, second] = this.classes.map(({sample, weights}) => {
      const scored = Array.from(weights, (_, i): [number, number] => {
        hand[0] = sample[2 * i];
        hand[1] = sample[2 * i + 1];
        return [evaluate(hand), i];
      }).sort((a, b) => a[0] - b[0]);
      return {order: Int32Array.from(scored, (s) => s[1]), scores: Int32Array.from(scored, (s) => s[0])};
    });
    return {...frame, order: [first.order, second.order], scores: [first.scores, second.scores]};
  }

  private decision(
    player: 0 | 1,
    put: [number, number],
    lastRaise: number,
    raises: number,
    historyIndex: number,
    ranks: Ranks | null,
    ahead: boolean,
  ): Node {
    const actions = this.menu(player, put, lastRaise, raises, historyIndex, ranks, ahead);
    const size = this.sizes[player];
    const next = historyIndex < this.spec.history.length ? this.spec.history[historyIndex] : null;
    const children = actions.map((action): Node => {
      const onPath = !ahead && next !== null && sameAction(action, next);
      // off the path nothing more of the history applies
      const nextIndex = onPath ? historyIndex + 1 : Infinity;
      if (action.type === 'fold')
        return {kind: 'fold', frame: ranks ?? this.frame, folder: player, put, values: this.scratch()};
      if (action.type === 'raise') {
        const after: [number, number] = [...put];
        after[player] = action.to;
        const added = action.to - put[1 - player];
        return this.decision(other(player), after, Math.max(added, lastRaise), raises + 1, nextIndex, ranks, ahead);
      }
      const after: [number, number] = action.type === 'call' ? [put[1 - player], put[1 - player]] : put;
      if (action.type === 'check' && player === 0)
        return this.decision(1, after, lastRaise, raises, nextIndex, ranks, ahead);
      return this.streetEnd(after, ranks);
    });
    return {
      kind: 'decision',
      player,
      put,
      actions,
      children,
      regrets: new Float64Array(size * actions.length),
      strategySum: new Float64Array(size * actions.length),
      strategy: new Float64Array(size * actions.length),
      reach: new Float64Array(size),
      values: this.scratch(),
    };
  }

  private streetEnd(put: [number, number], ranks: Ranks | null): Node {
    if (ranks) return {kind: 'showdown', put, ranks, values: this.scratch()};
    if (this.spec.board.length === 3 || put[0] >= this.spec.stack) {
      this.equity ??= this.allInEquity();
      return {kind: 'equity', put, values: this.scratch()};
    }
    return {
      kind: 'river',
      children: this.rivers().map(({slot, live, ranks: riverRanks}) => ({
        slot,
        live,
        node: this.decision(0, put, this.spec.minBet, 0, Infinity, riverRanks, true),
      })),
      reach: this.scratch(),
      otherReach: this.scratch(),
      values: this.scratch(),
    };
  }

  private riverCache: {slot: number; live: number; ranks: Ranks}[] | null = null;
  /** every river card, those of one slot together */
  private rivers() {
    if (this.riverCache) return this.riverCache;
    const {board} = this.spec;
    const live = liveCards(board);
    const suits = slotSuits(board);
    this.riverCache = [];
    for (let slot = 0; slot < 52; slot++) {
      if (!live[slot]) continue;
      const card = [0, 1, 2, 3]
        .map((suit) => (slot & ~3) + suit)
        .find((c) => suits[c & 3] === (slot & 3) && !board.includes(c))!;
      const river = {slot, live: live[slot]};
      this.riverCache.push({...river, ranks: this.rankBoth([...board, card], this.frameOf(board, river))});
    }
    return this.riverCache;
  }

  private scratch = () => new Float64Array(Math.max(...this.sizes));

  private menu(
    player: 0 | 1,
    put: [number, number],
    lastRaise: number,
    raises: number,
    historyIndex: number,
    ranks: Ranks | null,
    ahead: boolean,
  ): SolverAction[] {
    const {pot, stack, history} = this.spec;
    const facing = put[1 - player] - put[player];
    const asked = historyIndex === history.length;
    const streetName = ahead ? 'riverAhead' : ranks ? 'river' : this.spec.board.length === 3 ? 'flop' : 'turn';
    const actions: SolverAction[] =
      facing > 0
        ? [
            {type: 'fold', to: put[player]},
            {type: 'call', to: put[1 - player]},
          ]
        : [{type: 'check', to: put[player]}];
    const sizes = new Set<number>();
    const current = put[1 - player];
    if (current < stack) {
      const base = pot + 2 * current;
      const least = Math.min(current + lastRaise, stack);
      const add = (to: number) =>
        sizes.add(to >= COMMITTED_SHARE * stack ? stack : Math.min(stack, Math.max(least, to)));
      const addShare = (to: number) => add(roundToChips(to, least));
      const most = ahead
        ? MOST_RAISES_AHEAD
        : streetName === 'turn' && historyIndex > history.length
          ? MOST_RAISES_OFF_PATH
          : MOST_RAISES;
      if (raises < most) {
        if (facing > 0) {
          for (const fraction of asked ? ASKED_RAISE_FRACTIONS : [RAISE_FRACTION]) addShare(current + fraction * base);
        } else for (const fraction of BET_FRACTIONS[streetName][asked ? 'asked' : 'other']) addShare(fraction * base);
      }
      if (
        stack - current <= (asked ? ALL_IN_POTS : ALL_IN_POTS / 2) * base ||
        (most === MOST_RAISES && raises >= most - 1)
      )
        sizes.add(stack);
      if (asked && this.spec.alsoTo) add(this.spec.alsoTo);
    }
    // what really happened is in the tree at its real size, in place of the size nearest to it
    const real = history[historyIndex];
    if (real?.type === 'raise' && !sizes.has(real.to)) {
      const nearest = [...sizes].sort((a, b) => Math.abs(a - real.to) - Math.abs(b - real.to))[0];
      if (nearest !== undefined && nearest !== stack) sizes.delete(nearest);
      sizes.add(real.to);
    }
    for (const to of [...sizes].sort((a, b) => a - b)) actions.push({type: 'raise', to});
    if (real && !actions.some((action) => sameAction(action, real)))
      throw new Error(`Solver: ${real.type} to ${real.to} does not fit the street`);
    return actions;
  }

  /** every pair of classes' chance to win with no more betting: exact on the turn, over a spread of runouts on the flop */
  private allInEquity(): Float32Array {
    const {board, ranges} = this.spec;
    const counts = ranges.map(rangeSize);
    const [c0, c1] = [this.classes[0].of, this.classes[1].of];
    const [weights0, weights1] = [ranges[0].weights, ranges[1].weights];
    const width = this.sizes[1];
    const wins = new Float64Array(this.sizes[0] * width);
    const meetings = new Float64Array(this.sizes[0] * width);
    const rest = Array.from({length: 52}, (_, card) => card).filter((card) => !board.includes(card));
    const runouts: number[][] = [];
    if (board.length === 4) for (const card of rest) runouts.push([card]);
    else {
      const all: number[][] = [];
      for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) all.push([rest[i], rest[j]]);
      const rough = (this.spec.iterations ?? Infinity) < ROUGH_ITERATIONS;
      runouts.push(...evenRunouts(all, rough || counts[0] * counts[1] > WIDE_PAIRS ? FEWER_RUNOUTS : RUNOUTS_PER_FLOP));
    }
    const scores = counts.map((count) => new Int32Array(count));
    const hand = new Uint8Array(7);
    const packed = new Int32Array(counts[1]);
    const packedCards = new Uint8Array(2 * counts[1]);
    const packedIndex = new Int32Array(counts[1]);
    const [first, second] = [ranges[0].cards, ranges[1].cards];
    // each class's win rate on each runout: its spread over the runouts is the hand's swing
    const spread = this.sizes.map((size) => ({sum: new Float64Array(size), squares: new Float64Array(size), runs: 0}));
    for (const runout of runouts) {
      const won = this.sizes.map((size) => new Float64Array(size));
      const met = this.sizes.map((size) => new Float64Array(size));
      hand.set(board, 2);
      hand.set(runout, 2 + board.length);
      for (const player of [0, 1] as const) {
        const {cards} = ranges[player];
        for (let i = 0; i < counts[player]; i++) {
          hand[0] = cards[2 * i];
          hand[1] = cards[2 * i + 1];
          scores[player][i] = runout.includes(hand[0]) || runout.includes(hand[1]) ? -1 : evaluate(hand);
        }
      }
      // the hot loop of a flop solve: theirs are packed first, so each pair costs a few reads
      let live = 0;
      for (let j = 0; j < counts[1]; j++) {
        if (scores[1][j] < 0) continue;
        packed[live] = scores[1][j];
        packedCards[2 * live] = second[2 * j];
        packedCards[2 * live + 1] = second[2 * j + 1];
        packedIndex[live++] = j;
      }
      const [won1, met1] = [won[1], met[1]];
      for (let i = 0; i < counts[0]; i++) {
        const mine = scores[0][i];
        if (mine < 0) continue;
        const row = c0[i] * width;
        const a = first[2 * i];
        const b = first[2 * i + 1];
        const mass = weights0[i];
        let myWins = 0;
        let myMass = 0;
        for (let k = 0; k < live; k++) {
          const c = packedCards[2 * k];
          const d = packedCards[2 * k + 1];
          if (a === c || a === d || b === c || b === d) continue;
          const j = packedIndex[k];
          const theirs = packed[k];
          const their = c1[j];
          const result = mine > theirs ? 1 : mine === theirs ? 0.5 : 0;
          meetings[row + their]++;
          wins[row + their] += result;
          myWins += weights1[j] * result;
          myMass += weights1[j];
          won1[their] += mass * (1 - result);
          met1[their] += mass;
        }
        won[0][c0[i]] += myWins;
        met[0][c0[i]] += myMass;
      }
      spread.forEach((s, player) => {
        s.runs++;
        won[player].forEach((amount, c) => {
          const rate = met[player][c] > 0 ? amount / met[player][c] : 0.5;
          s.sum[c] += rate;
          s.squares[c] += rate * rate;
        });
      });
    }
    this.swing = spread.map(({sum, squares, runs}) =>
      sum.map((total, c) => {
        const mean = total / runs;
        return Math.max(0, squares[c] / runs - mean * mean) / Math.max(0.02, mean * (1 - mean));
      }),
    ) as [Float64Array, Float64Array];
    const together = new Float64Array(wins.length);
    for (let i = 0; i < counts[0]; i++)
      for (let j = 0; j < counts[1]; j++) {
        const a = first[2 * i];
        const b = first[2 * i + 1];
        const c = second[2 * j];
        const d = second[2 * j + 1];
        if (a !== c && a !== d && b !== c && b !== d) together[c0[i] * width + c1[j]]++;
      }
    const inRange = this.classes.map((classes) => {
      const count = new Float64Array(classes.weights.length);
      for (const c of classes.of) count[c]++;
      return count;
    });
    return Float32Array.from(wins, (won, at) => {
      if (!meetings[at]) return 0;
      const possible = together[at] / (inRange[0][Math.floor(at / width)] * inRange[1][at % width]);
      return (won / meetings[at]) * possible;
    });
  }

  // ---- values at the ends of the tree

  /** total weight of the hands in `reach` that share no card with each of the player's hands, into `out` */
  private compatible(player: 0 | 1, reach: Float64Array, out: Float64Array, frame: Frame) {
    const mine = this.classes[player].slots;
    const theirs = this.classes[1 - player].slots;
    const {slotSums} = this;
    const {cardShare} = frame;
    const twinShare = frame.twinShare[player];
    slotSums.fill(0);
    let total = 0;
    for (let j = 0; j < this.sizes[1 - player]; j++) {
      const weight = reach[j];
      if (!weight) continue;
      total += weight;
      slotSums[theirs[2 * j]] += weight;
      slotSums[theirs[2 * j + 1]] += weight;
    }
    const twin = this.twin[player];
    for (let i = 0; i < this.sizes[player]; i++) {
      const a = mine[2 * i];
      const b = mine[2 * i + 1];
      const same = twin[i] >= 0 ? reach[twin[i]] * twinShare[i] : 0;
      out[i] = Math.max(0, total - slotSums[a] * cardShare[a] - slotSums[b] * cardShare[b] + same);
    }
  }

  private showdownValues(node: ShowdownNode, player: 0 | 1, reach: Float64Array): Float64Array {
    const {values, ranks, put} = node;
    const mine = this.classes[player].slots;
    const theirs = this.classes[1 - player].slots;
    const {cardShare} = ranks;
    const twinShare = ranks.twinShare[player];
    const [myOrder, theirOrder] = [ranks.order[player], ranks.order[1 - player]];
    const [myScores, theirScores] = [ranks.scores[player], ranks.scores[1 - player]];
    const {blocked, slotSums, tieSums} = this;
    this.compatible(player, reach, blocked, ranks);
    values.fill(0);
    slotSums.fill(0);
    let beaten = 0;
    let at = 0;
    const {pot} = this.spec;
    const win = pot + put[1 - player];
    const lose = -put[player];
    for (let i = 0; i < myOrder.length;) {
      const score = myScores[i];
      for (; at < theirOrder.length && theirScores[at] < score; at++) {
        const j = theirOrder[at];
        const weight = reach[j];
        beaten += weight;
        slotSums[theirs[2 * j]] += weight;
        slotSums[theirs[2 * j + 1]] += weight;
      }
      let tied = 0;
      let tieEnd = at;
      for (; tieEnd < theirOrder.length && theirScores[tieEnd] === score; tieEnd++) {
        const j = theirOrder[tieEnd];
        const weight = reach[j];
        tied += weight;
        tieSums[theirs[2 * j]] += weight;
        tieSums[theirs[2 * j + 1]] += weight;
      }
      for (; i < myOrder.length && myScores[i] === score; i++) {
        const hand = myOrder[i];
        const a = mine[2 * hand];
        const b = mine[2 * hand + 1];
        const wins = beaten - slotSums[a] * cardShare[a] - slotSums[b] * cardShare[b];
        const twin = this.twin[player][hand];
        const ties =
          tied -
          tieSums[a] * cardShare[a] -
          tieSums[b] * cardShare[b] +
          (twin >= 0 ? reach[twin] * twinShare[hand] : 0);
        values[hand] = wins * win + ties * (pot / 2) + (blocked[hand] - wins - ties) * lose;
      }
      for (let k = at; k < tieEnd; k++) {
        const j = theirOrder[k];
        tieSums[theirs[2 * j]] = 0;
        tieSums[theirs[2 * j + 1]] = 0;
      }
    }
    return values;
  }

  private equityValues(node: EquityNode, player: 0 | 1, reach: Float64Array): Float64Array {
    const {values, put} = node;
    const equity = this.equity!;
    const [n0, n1] = this.sizes;
    const {blocked} = this;
    this.compatible(player, reach, blocked, this.frame);
    values.fill(0);
    if (player === 0)
      for (let i = 0; i < n0; i++) {
        let sum = 0;
        const row = i * n1;
        for (let j = 0; j < n1; j++) sum += reach[j] * equity[row + j];
        values[i] = sum;
      }
    else {
      for (let i = 0; i < n0; i++) {
        const weight = reach[i];
        if (!weight) continue;
        const row = i * n1;
        for (let j = 0; j < n1; j++) values[j] += weight * equity[row + j];
      }
      for (let j = 0; j < n1; j++) values[j] = blocked[j] - values[j];
    }
    const pot = this.spec.pot + put[0] + put[1];
    const behind = (this.spec.stack - put[0]) / pot;
    const worth = (equity: number, i: number) => {
      if (behind <= 0) return equity;
      const share = realizedShare(equity, this.swing![player][i], player === 1, behind);
      return this.spec.crowd && equity < 0.5 ? Math.min(equity, share) : share;
    };
    for (let i = 0; i < this.sizes[player]; i++) {
      const weight = blocked[i];
      if (weight < 1e-12) {
        values[i] = 0;
        continue;
      }
      values[i] = weight * (pot * worth(values[i] / weight, i) - put[player]);
    }
    return values;
  }

  // ---- iterations

  private run(iterations: number) {
    const reaches = this.classes.map(({weights}) => weights);
    for (let t = 1; t <= iterations; t++)
      for (const player of [0, 1] as const) this.train(this.root, player, reaches[player], reaches[1 - player], t);
  }

  private currentStrategy(node: DecisionNode) {
    const size = this.sizes[node.player];
    const count = node.actions.length;
    const {regrets, strategy} = node;
    for (let hand = 0; hand < size; hand++) {
      let sum = 0;
      for (let a = 0; a < count; a++) sum += regrets[a * size + hand];
      for (let a = 0; a < count; a++) strategy[a * size + hand] = sum > 0 ? regrets[a * size + hand] / sum : 1 / count;
    }
  }

  private train(node: Node, player: 0 | 1, reach: Float64Array, otherReach: Float64Array, t: number): Float64Array {
    if (node.kind !== 'decision')
      return this.endValues(
        node,
        player,
        otherReach,
        (child, other, own) => this.train(child, player, own!, other, t),
        reach,
      );
    this.currentStrategy(node);
    const {values, strategy, actions, regrets, strategySum} = node;
    const size = this.sizes[node.player];
    values.fill(0);
    if (node.player === player) {
      for (let a = 0; a < actions.length; a++) {
        const offset = a * size;
        for (let i = 0; i < size; i++) node.reach[i] = reach[i] * strategy[offset + i];
        const childValues = this.train(node.children[a], player, node.reach, otherReach, t);
        for (let i = 0; i < size; i++) {
          regrets[offset + i] += childValues[i];
          values[i] += strategy[offset + i] * childValues[i];
        }
      }
      for (let a = 0; a < actions.length; a++) {
        const offset = a * size;
        for (let i = 0; i < size; i++) {
          const regret = regrets[offset + i] - values[i];
          regrets[offset + i] = regret > 0 ? regret : 0;
          // a hand the range never has still learns its best play
          strategySum[offset + i] += t * t * strategy[offset + i] * (reach[i] + 1e-9);
        }
      }
      return values;
    }
    const mySize = this.sizes[player];
    for (let a = 0; a < actions.length; a++) {
      const offset = a * size;
      for (let j = 0; j < size; j++) node.reach[j] = otherReach[j] * strategy[offset + j];
      if (!anyWeight(node.reach, size)) continue;
      const childValues = this.train(node.children[a], player, reach, node.reach, t);
      for (let i = 0; i < mySize; i++) values[i] += childValues[i];
    }
    return values;
  }

  private endValues(
    node: Exclude<Node, DecisionNode>,
    player: 0 | 1,
    otherReach: Float64Array,
    recurse: (child: Node, otherReach: Float64Array, ownReach?: Float64Array) => Float64Array,
    /** training: the player's own reach */
    ownReach?: Float64Array,
  ): Float64Array {
    switch (node.kind) {
      case 'fold': {
        const amount = node.folder === player ? -node.put[player] : this.spec.pot + node.put[1 - player];
        this.compatible(player, otherReach, node.values, node.frame);
        for (let i = 0; i < this.sizes[player]; i++) node.values[i] *= amount;
        return node.values;
      }
      case 'showdown':
        return this.showdownValues(node, player, otherReach);
      case 'equity':
        return this.equityValues(node, player, otherReach);
      case 'river': {
        node.values.fill(0);
        const mine = this.classes[player].slots;
        const theirs = this.classes[1 - player].slots;
        const mySize = this.sizes[player];
        const theirSize = this.sizes[1 - player];
        for (const {node: child, slot, live} of node.children) {
          for (let j = 0; j < theirSize; j++)
            node.otherReach[j] = otherReach[j] * (1 - heldShare(theirs, j, slot, live));
          if (ownReach)
            for (let i = 0; i < mySize; i++) node.reach[i] = ownReach[i] * (1 - heldShare(mine, i, slot, live));
          const childValues = recurse(child, node.otherReach, ownReach && node.reach);
          // 44 rivers miss both hands
          for (let i = 0; i < mySize; i++)
            node.values[i] += (live / 44) * (1 - heldShare(mine, i, slot, live)) * childValues[i];
        }
        return node.values;
      }
    }
  }

  // ---- answers

  /** the player's values against the opponent's average strategy (bent by `tendency`), playing its own average
      strategy, or its best one */
  private evaluate(
    node: Node,
    player: 0 | 1,
    otherReach: Float64Array,
    best: boolean,
    tendency: Tendency | null,
  ): Float64Array {
    if (node.kind !== 'decision')
      return this.endValues(node, player, otherReach, (child, reach) =>
        this.evaluate(child, player, reach, best, tendency),
      );
    const size = this.sizes[node.player];
    const {values, actions} = node;
    const mySize = this.sizes[player];
    if (node.player === player) {
      values.fill(best ? -Infinity : 0);
      for (let a = 0; a < actions.length; a++) {
        const childValues = this.evaluate(node.children[a], player, otherReach, best, tendency);
        for (let i = 0; i < mySize; i++)
          if (best) values[i] = Math.max(values[i], childValues[i]);
          else values[i] += averageOf(node, size, a, i) * childValues[i];
      }
      return values;
    }
    values.fill(0);
    const strategy = this.averageStrategy(node, tendency);
    for (let a = 0; a < actions.length; a++) {
      const reach = new Float64Array(size);
      for (let j = 0; j < size; j++) reach[j] = otherReach[j] * strategy[a * size + j];
      if (!anyWeight(reach, size)) continue;
      const childValues = this.evaluate(node.children[a], player, reach, best, tendency);
      for (let i = 0; i < mySize; i++) values[i] += childValues[i];
    }
    return values;
  }

  private averageStrategy(node: DecisionNode, tendency: Tendency | null = null): Float64Array {
    const size = this.sizes[node.player];
    const {actions} = node;
    const strategy = new Float64Array(size * actions.length);
    for (let a = 0; a < actions.length; a++)
      for (let i = 0; i < size; i++) strategy[a * size + i] = averageOf(node, size, a, i);
    if (!tendency) return strategy;
    // folds and raises are scaled; the passive play (check or call) takes up the difference
    const passive = actions.findIndex((action) => action.type === 'check' || action.type === 'call');
    for (let i = 0; i < size; i++) {
      let used = 0;
      for (let a = 0; a < actions.length; a++) {
        if (a === passive) continue;
        strategy[a * size + i] *= actions[a].type === 'fold' ? tendency.folds : tendency.raises;
        used += strategy[a * size + i];
      }
      if (used > 1) for (let a = 0; a < actions.length; a++) strategy[a * size + i] *= a === passive ? 0 : 1 / used;
      else strategy[passive * size + i] = 1 - used;
    }
    return strategy;
  }

  /** the node the history leads to, and both ranges as they stand there */
  private follow(tendency: Tendency | null = null, askedPlayer: 0 | 1 | null = null) {
    let node = this.root;
    const weights = this.classes.map((classes) => Float64Array.from(classes.weights)) as [Float64Array, Float64Array];
    for (const step of this.spec.history) {
      if (node.kind !== 'decision') throw new Error('Solver: the history runs past the end of the street');
      const a = node.actions.findIndex((action) => sameAction(action, step));
      const size = this.sizes[node.player];
      const strategy = this.averageStrategy(node, node.player === askedPlayer ? null : tendency);
      const reach = weights[node.player];
      for (let i = 0; i < size; i++) reach[i] *= strategy[a * size + i];
      node = node.children[a];
    }
    return {node, weights};
  }

  /** both ranges after the whole history, for the next street */
  rangesAfter(): [Range, Range] {
    const {weights} = this.follow();
    return [0, 1].map((player) => ({
      cards: this.spec.ranges[player].cards,
      weights: this.byHand(player as 0 | 1, weights[player]),
    })) as [Range, Range];
  }

  /** class weights shared out over the range's hands, in proportion to what each had */
  private byHand(player: 0 | 1, classWeights: Float64Array): Float64Array {
    const {of, weights} = this.classes[player];
    return this.spec.ranges[player].weights.map((weight, i) => (weight * classWeights[of[i]]) / weights[of[i]]);
  }

  /** the class two cards play as, for reading a Decision; -1 when the range has no such hand */
  classOf(player: 0 | 1, a: number, b: number): number {
    const {cards} = this.spec.ranges[player];
    for (let i = 0; i < cards.length / 2; i++)
      if (pairKey(cards[2 * i], cards[2 * i + 1]) === pairKey(a, b)) return this.classes[player].of[i];
    return -1;
  }

  /** what to do where the history ends. `tendency` bends the opponent, and the asker then plays its best reply. */
  decide(tendency: Tendency | null = null): Decision {
    const start = this.follow();
    if (start.node.kind !== 'decision') throw new Error('Solver: no decision here');
    const {node} = start;
    const {player} = node;
    const {weights} = tendency ? this.follow(tendency, player) : start;
    const size = this.sizes[player];
    const reach = weights[1 - player];
    const total = new Float64Array(size);
    this.compatible(player, reach, total, this.frame);
    const values = new Float64Array(size * node.actions.length);
    const opponentFolds: Decision['opponentFolds'] = [];
    node.actions.forEach((action, a) => {
      const child = node.children[a];
      const childValues = this.evaluate(child, player, reach, tendency !== null, tendency);
      for (let i = 0; i < size; i++)
        values[a * size + i] = total[i] > 0 ? childValues[i] / total[i] + node.put[player] : 0;
      const folds =
        action.type === 'raise' && child.kind === 'decision'
          ? child.actions.findIndex((reply) => reply.type === 'fold')
          : -1;
      const theirSize = this.sizes[1 - player];
      if (folds < 0 || child.kind !== 'decision') opponentFolds.push(null);
      else {
        const strategy = this.averageStrategy(child, tendency);
        opponentFolds.push(Float64Array.from(this.classes[1 - player].of, (c) => strategy[folds * theirSize + c]));
      }
    });
    return {
      player,
      actions: node.actions,
      strategy: this.averageStrategy(node),
      values,
      opponentWeights: this.byHand(other(player), reach),
      ownWeights: this.byHand(player, weights[player]),
      opponentFolds,
    };
  }

  /** how far from unbeatable the solution is: what best replies would gain, as a share of the pot */
  exploitability(): number {
    let gain = 0;
    for (const player of [0, 1] as const) {
      const {weights} = this.classes[player];
      const theirs = this.classes[1 - player].weights;
      const best = Float64Array.from(this.evaluate(this.root, player, theirs, true, null));
      const average = this.evaluate(this.root, player, theirs, false, null);
      const total = new Float64Array(this.sizes[player]);
      this.compatible(player, theirs, total, this.frame);
      let sum = 0;
      let mass = 0;
      for (let i = 0; i < weights.length; i++) {
        sum += weights[i] * (best[i] - average[i]);
        mass += weights[i] * total[i];
      }
      gain += sum / mass;
    }
    return gain / 2 / this.spec.pot;
  }

  /** each class's average value from the start of the street, in dollars */
  rootValues(player: 0 | 1): Float64Array {
    const theirs = this.classes[1 - player].weights;
    const values = this.evaluate(this.root, player, theirs, false, null);
    const total = new Float64Array(this.sizes[player]);
    this.compatible(player, theirs, total, this.frame);
    return total.map((mass, i) => (mass > 0 ? values[i] / mass : 0));
  }
}

/** which suits still matter: `slotSuits(board)[suit]` is the suit itself, or the one suit all the rest stand for. A suit
    matters when enough of it is on the board for a flush with one more card in hand per card to come. */
function slotSuits(board: readonly number[]): number[] {
  const onBoard = [0, 0, 0, 0];
  for (const card of board) onBoard[card & 3]++;
  const needed = board.length === 5 ? 3 : 2;
  const rest = onBoard.findIndex((count) => count < needed);
  return onBoard.map((count, suit) => (count < needed ? rest : suit));
}
/** by slot: how many of its cards are not on the board */
function liveCards(board: readonly number[]): Float64Array {
  const live = new Float64Array(52);
  const suits = slotSuits(board);
  for (let card = 0; card < 52; card++) if (!board.includes(card)) live[(card & ~3) + suits[card & 3]]++;
  return live;
}
/** the chance that hand `i` holds the one card dealt from a slot with `live` cards */
const heldShare = (slots: Uint8Array, i: number, slot: number, live: number) =>
  ((slots[2 * i] === slot ? 1 : 0) + (slots[2 * i + 1] === slot ? 1 : 0)) / live;

/** merges a range's hands into classes that play the same on this board */
function classesOf(range: Range, board: readonly number[]): Classes {
  const suits = slotSuits(board);
  const onBoard = [0, 0, 0, 0];
  for (const card of board) onBoard[card & 3]++;
  const live = liveCards(board);
  const indexByKey = new Map<number, number>();
  const slots: number[] = [];
  const sample: number[] = [];
  const weights: number[] = [];
  const keys: number[] = [];
  const of = new Int32Array(rangeSize(range));
  for (let i = 0; i < of.length; i++) {
    const [a, b] = [range.cards[2 * i], range.cards[2 * i + 1]];
    const [s, t] = [(a & ~3) + suits[a & 3], (b & ~3) + suits[b & 3]].sort((x, y) => y - x);
    // on the flop two cards of a suit the board has one of can still make a flush: a class of their own
    const backdoor = board.length === 3 && (a & 3) === (b & 3) && onBoard[a & 3] === 1;
    const key = s * 52 + t + (backdoor ? BACKDOOR_KEY : 0);
    let index = indexByKey.get(key);
    if (index === undefined) {
      index = keys.length;
      indexByKey.set(key, index);
      keys.push(key);
      slots.push(s, t);
      sample.push(a, b);
      weights.push(0);
    }
    weights[index] += range.weights[i];
    of[i] = index;
  }
  return {
    slots: Uint8Array.from(slots),
    sample: Uint8Array.from(sample),
    weights: Float64Array.from(weights),
    keys: Int32Array.from(keys),
    combos: Float64Array.from(weights, (_, i) => {
      const [s, t] = [slots[2 * i], slots[2 * i + 1]];
      return s === t ? (live[s] * (live[s] - 1)) / 2 : live[s] * live[t];
    }),
    of,
  };
}
const BACKDOOR_KEY = 52 * 52;
const anyWeight = (reach: Float64Array, size: number) => {
  for (let i = 0; i < size; i++) if (reach[i] > 0) return true;
  return false;
};
const pairKey = (a: number, b: number) => (a < b ? a * 52 + b : b * 52 + a);
const other = (player: 0 | 1): 0 | 1 => (player === 0 ? 1 : 0);
const sameAction = (a: SolverAction, b: SolverAction) => a.type === b.type && (a.type !== 'raise' || a.to === b.to);
