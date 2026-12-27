/* What the table has shown about each seat: counts anyone at the table could keep. Pure. */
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
