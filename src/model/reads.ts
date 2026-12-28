/* What the table has shown about each seat: counts anyone at the table could keep, and what they say about how to play
   against it. Pure. */
import type {GameState} from './game.ts';
import type {Tendency} from './solver.ts';

export interface SeatRead {
  hands: number;
  /** hands it put money in before the flop by choice */
  playedHands: number;
  /** hands it raised before the flop */
  raisedHands: number;
  /** ...and how many a balanced player would have raised, at tables of those sizes */
  usualRaises: number;
  /** times it faced a bet or raise after the flop, and how often it folded */
  facedBet: number;
  foldedToBet: number;
  /** times it could bet or raise after the flop, and how often it did */
  couldBet: number;
  bet: number;
  /** how many of those times came with three or more still in, when everyone folds more and bets less */
  facedBetInCrowd: number;
  couldBetInCrowd: number;
}
/** how often a balanced player raises before the flop, by players still in the game (measured on balanced bots) */
export const TYPICAL_RAISES: Record<number, number> = {
  2: 0.5,
  3: 0.19,
  4: 0.17,
  5: 0.15,
  6: 0.13,
  7: 0.12,
  8: 0.11,
  9: 0.1,
};

/** by seat */
export type Reads = SeatRead[];

export const noReads = (players: number): Reads =>
  Array.from({length: players}, () => ({
    hands: 0,
    playedHands: 0,
    raisedHands: 0,
    usualRaises: 0,
    facedBet: 0,
    foldedToBet: 0,
    couldBet: 0,
    bet: 0,
    facedBetInCrowd: 0,
    couldBetInCrowd: 0,
  }));

/** the counts after one more finished hand */
export function updateReads(reads: Reads, hand: Pick<GameState, 'log' | 'players'>): Reads {
  return reads.map((read, seat) => {
    const mine = hand.log.filter((action) => action.seat === seat);
    const preflop = mine.filter((action) => action.street === 'preflop');
    const next = {
      ...read,
      hands: read.hands + 1,
      playedHands: read.playedHands + (preflop.some((a) => a.type === 'call' || a.type === 'raise') ? 1 : 0),
      raisedHands: read.raisedHands + (preflop.some((a) => a.type === 'raise') ? 1 : 0),
      usualRaises: read.usualRaises + TYPICAL_RAISES[hand.players],
    };
    hand.log.forEach((action, i) => {
      if (action.seat !== seat || action.street === 'preflop') return;
      const facing = hand.log.slice(0, i).some((a) => a.street === action.street && a.type === 'raise');
      const folded = hand.log.slice(0, i).filter((a) => a.type === 'fold').length;
      const crowd = hand.players - folded > 2 ? 1 : 0;
      next.couldBet++;
      next.couldBetInCrowd += crowd;
      if (action.type === 'raise') next.bet++;
      if (facing) {
        next.facedBet++;
        next.facedBetInCrowd += crowd;
        if (action.type === 'fold') next.foldedToBet++;
      }
    });
    return next;
  });
}

/** how often balanced players do these things with one opponent left, and with more (measured on balanced bots at a table of
    callers) */
const TYPICAL = {foldToBet: {alone: 0.46, crowd: 0.7}, bet: {alone: 0.36, crowd: 0.14}};
/** a read counts for little until there are this many chances behind it */
const DOUBT = 10;
const FEWEST_CHANCES = 8;
/** a habit is worth naming from this far off typical */
const NOTABLE = 1.25;

/** how often it does something, compared with how often a balanced player would have in the same spots */
function rate(times: number, chances: number, inCrowd: number, typical: {alone: number; crowd: number}): number {
  const usual = ((chances - inCrowd) * typical.alone + inCrowd * typical.crowd) / chances;
  return (times + DOUBT * usual) / (chances + DOUBT) / usual;
}

type HabitName = 'foldy' | 'sticky' | 'wild' | 'timid';
export interface Habit extends Tendency {
  /** the count behind it: "folded to 12 of 15 bets" */
  seen: string;
  /** what it is, and what to do about it in general */
  habit: string;
  /** why each move works against it */
  lesson: Record<ActionType, string>;
}
type ActionType = 'fold' | 'check' | 'call' | 'raise';
const HABIT: Record<HabitName, string> = {
  foldy: 'Folds too much. Bluff more, and believe the calls.',
  sticky: 'Calls too much. Bet your good hands bigger and skip the bluffs.',
  wild: 'Bets too much. Call more often and let the bets come.',
  timid: 'Rarely bets without a hand. Give those bets credit.',
};
const LESSON: Record<HabitName, Record<ActionType, string>> = {
  foldy: {
    raise: 'a bet wins the pot more often than it should',
    check: 'only better hands would call a bet',
    call: 'staying in keeps the chance to take it later',
    fold: 'this time the hand is real',
  },
  sticky: {
    raise: 'worse hands will pay you',
    check: 'a bluff will get called',
    call: 'a raise would not fold anything out',
    fold: 'there is no bluffing your way out of this one',
  },
  wild: {
    raise: 'many of those bets are weak',
    check: 'let the bet come to you',
    call: 'many of those bets are weak',
    fold: 'the hand is too weak even against that',
  },
  timid: {
    raise: 'without a bet of their own they are usually weak',
    check: 'a free card is likely',
    call: 'the price is still good enough',
    fold: 'when they bet, they have it',
  },
};

/** how a seat strays from balanced play after the flop, or null when nothing stands out yet */
export function tendencyOf(read: SeatRead | undefined): Habit | null {
  if (!read) return null;
  const folds =
    read.facedBet >= FEWEST_CHANCES
      ? rate(read.foldedToBet, read.facedBet, read.facedBetInCrowd, TYPICAL.foldToBet)
      : 1;
  const raises = read.couldBet >= FEWEST_CHANCES ? rate(read.bet, read.couldBet, read.couldBetInCrowd, TYPICAL.bet) : 1;
  const [foldy, sticky] = [folds > NOTABLE, folds < 1 / NOTABLE];
  const [wild, timid] = [raises > NOTABLE, raises < 1 / NOTABLE];
  if (!foldy && !sticky && !wild && !timid) return null;
  const seen =
    foldy || sticky
      ? `folded to ${read.foldedToBet} of ${read.facedBet} bets`
      : `bet or raised ${read.bet} of ${read.couldBet} chances`;
  const habit = foldy ? 'foldy' : sticky ? 'sticky' : wild ? 'wild' : 'timid';
  return {
    folds: Math.min(2, Math.max(0.35, folds)),
    raises: Math.min(2, Math.max(0.35, raises)),
    seen,
    habit: HABIT[habit],
    lesson: LESSON[habit],
  };
}
