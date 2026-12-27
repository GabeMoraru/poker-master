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
  /** times it faced a bet or raise after the flop, and how often it folded */
  facedBet: number;
  foldedToBet: number;
  /** times it could bet or raise after the flop, and how often it did */
  couldBet: number;
  bet: number;
}
/** by seat */
export type Reads = SeatRead[];

export const noReads = (players: number): Reads =>
  Array.from({length: players}, () => ({
    hands: 0,
    playedHands: 0,
    raisedHands: 0,
    facedBet: 0,
    foldedToBet: 0,
    couldBet: 0,
    bet: 0,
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
    };
    hand.log.forEach((action, i) => {
      if (action.seat !== seat || action.street === 'preflop') return;
      const facing = hand.log.slice(0, i).some((a) => a.street === action.street && a.type === 'raise');
      next.couldBet++;
      if (action.type === 'raise') next.bet++;
      if (facing) {
        next.facedBet++;
        if (action.type === 'fold') next.foldedToBet++;
      }
    });
    return next;
  });
}

/** how often balanced players do these things here (measured on the Hard bots: tools/simulate.mjs) */
export const TYPICAL = {foldToBet: 0.42, bet: 0.32};
/** a read counts for little until there are this many chances behind it */
const DOUBT = 10;
const FEWEST_CHANCES = 8;
/** a habit is worth naming from this far off typical */
const NOTABLE = 1.25;

const rate = (times: number, chances: number, typical: number) =>
  (times + DOUBT * typical) / (chances + DOUBT) / typical;

/** how a seat strays from balanced play after the flop, or null when nothing stands out yet */
export function tendencyOf(read: SeatRead | undefined): (Tendency & {text: string}) | null {
  if (!read) return null;
  const folds = read.facedBet >= FEWEST_CHANCES ? rate(read.foldedToBet, read.facedBet, TYPICAL.foldToBet) : 1;
  const raises = read.couldBet >= FEWEST_CHANCES ? rate(read.bet, read.couldBet, TYPICAL.bet) : 1;
  const [foldy, sticky] = [folds > NOTABLE, folds < 1 / NOTABLE];
  const [wild, timid] = [raises > NOTABLE, raises < 1 / NOTABLE];
  if (!foldy && !sticky && !wild && !timid) return null;
  const seen =
    foldy || sticky
      ? `folded to ${read.foldedToBet} of ${read.facedBet} bets`
      : `bet or raised ${read.bet} of ${read.couldBet} chances`;
  const habit = foldy
    ? 'folds too much, so bluff more'
    : sticky
      ? 'calls too much, so bet good hands and skip the bluffs'
      : wild
        ? 'bets too much, so call more and let the bets come'
        : 'rarely bets without a hand, so give those bets credit';
  return {
    folds: Math.min(2, Math.max(0.35, folds)),
    raises: Math.min(2, Math.max(0.35, raises)),
    text: `${seen}: ${habit}.`,
  };
}
