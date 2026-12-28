/* Hand strength of 5 to 7 cards as one number (higher wins, equal splits), and its name in words. Pure. */
import {RANK_NAME} from './cards.ts';

/** highest rank of the best straight in a 13-bit rank mask, or -1 */
const STRAIGHT_HIGH = new Int8Array(8192).fill(-1);
/** the five highest bits of a rank mask */
const TOP_FIVE = new Uint16Array(8192);
const topBits = (mask: number, count: number) => {
  let result = 0;
  for (let bit = 12; bit >= 0 && count > 0; bit--)
    if (mask & (1 << bit)) {
      result |= 1 << bit;
      count--;
    }
  return result;
};
for (let mask = 0; mask < 8192; mask++) {
  TOP_FIVE[mask] = topBits(mask, 5);
  for (let high = 12; high >= 3; high--) {
    const needed = high === 3 ? 0b1000000001111 : 0b11111 << (high - 4);
    if ((mask & needed) === needed) {
      STRAIGHT_HIGH[mask] = high;
      break;
    }
  }
}
const highestBit = (mask: number) => (mask ? 1 << (31 - Math.clz32(mask)) : 0);
const popCount = (mask: number) => {
  let count = 0;
  for (; mask; mask &= mask - 1) count++;
  return count;
};

export const CATEGORIES = [
  'high card',
  'pair',
  'two pair',
  'three of a kind',
  'straight',
  'flush',
  'full house',
  'four of a kind',
  'straight flush',
] as const;
export const categoryOf = (score: number) => score >> 26;
const ROYAL_FLUSH = (8 << 26) | 12;
/** "two pair" */
export const handType = (score: number) => (score === ROYAL_FLUSH ? 'royal flush' : CATEGORIES[categoryOf(score)]);

/** strength of the first `count` card ids in `cards` */
export function evaluate(cards: ArrayLike<number>, count = cards.length): number {
  let one = 0,
    two = 0,
    three = 0,
    four = 0,
    clubs = 0,
    diamonds = 0,
    hearts = 0,
    spades = 0;
  for (let i = 0; i < count; i++) {
    const card = cards[i];
    const bit = 1 << (card >> 2);
    four |= three & bit;
    three |= two & bit;
    two |= one & bit;
    one |= bit;
    switch (card & 3) {
      case 0:
        clubs |= bit;
        break;
      case 1:
        diamonds |= bit;
        break;
      case 2:
        hearts |= bit;
        break;
      default:
        spades |= bit;
    }
  }
  const flush =
    popCount(clubs) > 4
      ? clubs
      : popCount(diamonds) > 4
        ? diamonds
        : popCount(hearts) > 4
          ? hearts
          : popCount(spades) > 4
            ? spades
            : 0;
  if (flush && STRAIGHT_HIGH[flush] >= 0) return (8 << 26) | STRAIGHT_HIGH[flush];
  if (four) return (7 << 26) | (four << 13) | highestBit(one ^ four);
  if (three) {
    const trips = highestBit(three);
    const pair = highestBit(two ^ trips);
    if (pair) return (6 << 26) | (trips << 13) | pair;
    if (flush) return (5 << 26) | TOP_FIVE[flush];
    if (STRAIGHT_HIGH[one] >= 0) return (4 << 26) | STRAIGHT_HIGH[one];
    const rest = one ^ trips;
    const first = highestBit(rest);
    return (3 << 26) | (trips << 13) | first | highestBit(rest ^ first);
  }
  if (flush) return (5 << 26) | TOP_FIVE[flush];
  if (STRAIGHT_HIGH[one] >= 0) return (4 << 26) | STRAIGHT_HIGH[one];
  if (two) {
    const high = highestBit(two);
    const low = highestBit(two ^ high);
    if (low) return (2 << 26) | ((high | low) << 13) | highestBit(one ^ high ^ low);
    let rest = one ^ high;
    let kickers = 0;
    for (let i = 0; i < 3; i++) {
      const next = highestBit(rest);
      kickers |= next;
      rest ^= next;
    }
    return (1 << 26) | (high << 13) | kickers;
  }
  return TOP_FIVE[one];
}

/** "two pair, aces and nines" */
export function describeScore(score: number): string {
  const category = categoryOf(score);
  const highMask = (score >> 13) & 8191;
  const lowMask = score & 8191;
  const name = (mask: number) => RANK_NAME[31 - Math.clz32(mask)];
  const single = (index: number) => (index === 4 ? 'six' : RANK_NAME[index].slice(0, -1));
  switch (category) {
    case 8:
      return score === ROYAL_FLUSH ? 'a royal flush' : `a straight flush, ${single(lowMask)} high`;
    case 7:
      return `four ${name(highMask)}`;
    case 6:
      return `a full house, ${name(highMask)} over ${name(lowMask)}`;
    case 5:
      return `a flush, ${single(31 - Math.clz32(lowMask))} high`;
    case 4:
      return `a straight, ${single(lowMask)} high`;
    case 3:
      return `three ${name(highMask)}`;
    case 2: {
      const high = highestBit(highMask);
      return `two pair, ${name(high)} and ${name(highMask ^ high)}`;
    }
    case 1:
      return `a pair of ${name(highMask)}`;
    default:
      return `${single(31 - Math.clz32(lowMask))} high`;
  }
}
