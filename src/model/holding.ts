/* A hand and a board in a player's words: "top pair, weak kicker", a flush draw, a wet board. Pure. */
import {cardOf, RANK_NAME, type Card} from './cards.ts';
import {categoryOf, describeScore, evaluate} from './evaluate.ts';

/** from air to the strongest hands, as a player sorts them */
export type HoldingTier = 'air' | 'weak pair' | 'middling pair' | 'top pair' | 'overpair' | 'two pair or better';
export interface Holding {
  tier: HoldingTier;
  /** "top pair, king kicker" */
  name: string;
  /** what could still come: "a flush draw", "an open-ended straight draw" */
  draws: string[];
  /** cards left that complete a draw */
  outs: number;
  outCards: Card[];
  /** a flush draw that a higher flush can still beat */
  flushCanLose: boolean;
  /** the cards that make the hand, for lighting up */
  cards: Card[];
}

const rankOf = (card: number) => card >> 2;
const one = (rank: number) => (rank === 4 ? 'six' : RANK_NAME[rank].slice(0, -1));

export function readHolding(hole: readonly number[], board: readonly number[]): Holding {
  const all = [...hole, ...board];
  const score = evaluate(all);
  const category = categoryOf(score);
  const boardRanks = [...new Set(board.map(rankOf))].sort((a, b) => b - a);
  const boardCategory = categoryOf(evaluate(board));
  const [high, low] = [Math.max(...hole.map(rankOf)), Math.min(...hole.map(rankOf))];
  const {
    draws,
    outs,
    outCards,
    flushCanLose,
    cards: drawCards,
  } = board.length < 5 ? findDraws(hole, board, category) : NO_DRAWS;
  const lit = (ranks: number[]) => all.filter((card) => ranks.includes(rankOf(card))).map(cardOf);
  const base = {draws, outs, outCards, flushCanLose};

  if (category >= 2) {
    // a pair or better that is all on the board belongs to everyone
    const boardBest = board.length === 5 ? evaluate(board) : -1;
    if (boardBest === score)
      return {...base, tier: 'air', name: `${describeScore(score)}, all on the board`, cards: board.map(cardOf)};
    if (category === 3 && boardCategory === 3) return kickerOnly('trips on the board');
    if (category === 2 && boardCategory >= 1) {
      // one of the two pairs is the board's
      const paired = pairedRank(board);
      const mine = hole.map(rankOf).filter((rank) => boardRanks.includes(rank) || high === low);
      if (boardCategory === 2 && mine.every((rank) => rank < paired)) return kickerOnly('two pair on the board');
      const own = Math.max(...mine);
      if (own !== paired || boardCategory === 1) return pairHolding(own, ` on a paired board`);
    }
    const name =
      category === 3
        ? high === low
          ? `a set of ${RANK_NAME[high]}`
          : `trip ${RANK_NAME[mostCommon(all)]}`
        : describeScore(score);
    return {...base, tier: 'two pair or better', name, cards: strongestFive(all, score)};
  }
  if (category === 1 && boardCategory === 0) {
    const own = high === low ? high : hole.map(rankOf).find((rank) => boardRanks.includes(rank))!;
    return pairHolding(own, '');
  }
  return kickerOnly(category === 1 ? 'the board’s pair' : null);

  function pairHolding(rank: number, suffix: string): Holding {
    const cards = lit([rank]);
    if (high === low) {
      const above = boardRanks.filter((r) => r > rank).length;
      if (!above) return {...base, tier: 'overpair', name: `an overpair, ${RANK_NAME[rank]}${suffix}`, cards};
      return {
        ...base,
        tier: above === 1 ? 'middling pair' : 'weak pair',
        name: `pocket ${RANK_NAME[rank]}, under ${above === 1 ? 'one board card' : above + ' board cards'}${suffix}`,
        cards,
      };
    }
    const place = boardRanks.indexOf(rank);
    const kicker = rank === high ? low : high;
    if (place === 0) {
      // how many better kickers are out there
      const better = Array.from({length: 13}, (_, r) => r).filter((r) => r > kicker && !boardRanks.includes(r)).length;
      const grade = better === 0 ? 'top kicker' : `${one(kicker)} kicker`;
      return {...base, tier: 'top pair', name: `top pair, ${grade}${suffix}`, cards};
    }
    const last = place === boardRanks.length - 1;
    return {
      ...base,
      tier: place === 1 ? 'middling pair' : 'weak pair',
      name: `${last ? 'bottom' : place === 1 ? 'second' : 'a low'} pair, ${RANK_NAME[rank]}${suffix}`,
      cards,
    };
  }
  function kickerOnly(shared: string | null): Holding {
    const over = hole.filter((card) => rankOf(card) > boardRanks[0]).length;
    const plain = over === 2 ? 'two overcards' : `${one(high)} high`;
    return {
      ...base,
      tier: 'air',
      name: shared ? `${plain} with ${shared}` : plain,
      cards: drawCards.length ? drawCards : hole.map(cardOf),
    };
  }
}

const pairedRank = (cards: readonly number[]) =>
  cards.map(rankOf).find((rank, i, ranks) => ranks.indexOf(rank) !== i) ?? -1;
function mostCommon(cards: readonly number[]) {
  const counts = new Map<number, number>();
  for (const card of cards) counts.set(rankOf(card), (counts.get(rankOf(card)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0][0];
}
/** five cards that make the score; of equal ones the last given are kept */
export function strongestFive(cards: readonly number[], score: number): Card[] {
  if (cards.length === 5) return cards.map(cardOf);
  for (let i = 0; i < cards.length; i++) {
    const fewer = cards.filter((_, k) => k !== i);
    if (evaluate(fewer) === score) return strongestFive(fewer, score);
  }
  return cards.map(cardOf);
}

const NO_DRAWS = {draws: [] as string[], outs: 0, outCards: [] as Card[], flushCanLose: false, cards: [] as Card[]};
function findDraws(hole: readonly number[], board: readonly number[], category: number) {
  if (category >= 4) return NO_DRAWS;
  const all = [...hole, ...board];
  const draws: string[] = [];
  let flushCanLose = false;
  const outs = new Set<number>();
  const cards = new Set<number>();
  const rest = Array.from({length: 52}, (_, card) => card).filter((card) => !all.includes(card));
  for (let suit = 0; suit < 4; suit++) {
    const suited = all.filter((card) => (card & 3) === suit);
    const mine = hole.filter((card) => (card & 3) === suit);
    if (suited.length !== 4 || !mine.length) continue;
    const high = Math.max(...mine.map(rankOf));
    const higher = Array.from({length: 13}, (_, r) => r).filter(
      (r) => r > high && !suited.some((card) => rankOf(card) === r),
    ).length;
    flushCanLose = higher > 0;
    draws.push(higher === 0 ? 'the nut flush draw' : 'a flush draw');
    for (const card of rest) if ((card & 3) === suit) outs.add(card);
    suited.forEach((card) => cards.add(card));
  }
  // ranks that would complete a straight the board alone does not make
  const completes = (ranks: Set<number>) => {
    for (let top = 12; top >= 3; top--)
      if ([0, 1, 2, 3, 4].every((k) => ranks.has(top - k === -1 ? 12 : top - k))) return top;
    return -1;
  };
  const straightRanks = Array.from({length: 13}, (_, rank) => rank).filter((rank) => {
    const withMine = completes(new Set([...all.map(rankOf), rank]));
    return withMine >= 0 && withMine > completes(new Set([...board.map(rankOf), rank]));
  });
  if (straightRanks.length) {
    draws.push(straightRanks.length > 1 ? 'an open-ended straight draw' : 'a gutshot');
    for (const card of rest) if (straightRanks.includes(rankOf(card))) outs.add(card);
    if (!cards.size) hole.forEach((card) => cards.add(card));
  }
  return {draws, outs: outs.size, outCards: [...outs].map(cardOf), flushCanLose, cards: [...cards].map(cardOf)};
}

/** three of a suit on the board and its highest missing card in your hand, short of the flush: that card's rank */
export function flushBlocker(hole: readonly number[], board: readonly number[]): string | null {
  const suit = [0, 1, 2, 3].find((s) => board.filter((card) => (card & 3) === s).length === 3);
  const mine = hole.filter((card) => (card & 3) === suit);
  if (mine.length !== 1) return null;
  let missing = 12;
  while (board.includes(missing * 4 + suit!)) missing--;
  return rankOf(mine[0]) === missing ? one(missing) : null;
}

export interface BoardTexture {
  /** "a dry king-high board" */
  name: string;
  /** 0 dry to 1 very wet: how much the next cards and draws can change */
  wetness: number;
  paired: boolean;
  /** most cards of one suit */
  suited: number;
  highRank: number;
}
export function readBoard(board: readonly number[]): BoardTexture {
  const ranks = [...new Set(board.map(rankOf))].sort((a, b) => b - a);
  const suits = [0, 1, 2, 3].map((suit) => board.filter((card) => (card & 3) === suit).length);
  const suited = Math.max(...suits);
  // straights two hole cards can make
  let straights = 0;
  for (let top = 3; top <= 12; top++) {
    const window = [0, 1, 2, 3, 4].map((k) => (top - k === -1 ? 12 : top - k));
    if (window.filter((rank) => ranks.includes(rank)).length >= 3) straights++;
  }
  const near = ranks.some((rank, i) => i > 0 && ranks[i - 1] - rank <= 2 && rank >= 3);
  const paired = ranks.length < board.length;
  const wetness = Math.min(
    1,
    (suited >= 3 ? 0.5 : suited === 2 && board.length < 5 ? 0.3 : 0) +
      Math.min(0.5, straights * 0.2) +
      (near ? 0.15 : 0),
  );
  const feel =
    suited >= 4
      ? 'four-flush'
      : suited === 3
        ? 'three-suited'
        : wetness >= 0.55
          ? 'wet'
          : wetness >= 0.3
            ? 'fairly wet'
            : 'dry';
  return {
    name: `a ${feel}${paired ? ', paired' : ''} ${one(ranks[0])}-high board`,
    wetness,
    paired,
    suited,
    highRank: ranks[0],
  };
}
