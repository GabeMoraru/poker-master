/* What a flop hand is really worth: the share of the pot it wins on average once the turn and river are bet, which is
   not its equity. Strong hands win bets on top, weak ones get bet off the pot, draws ("swinging" hands, whose fate the
   next cards decide) win more than their equity, and position helps. Measured by solving turns and rivers:
   tools/calibrate-realization.mjs prints this table. Pure. */

interface Curves {
  /** share won by equity 0, 0.1 ... 1, for a hand whose strength is settled */
  steady: number[];
  /** ...and for a pure draw */
  swinging: number[];
}
/** pots left to bet, for each row of a table */
const DEPTHS = [0.4, 1.2, 3.5, 12];
const TABLES: {outOfPosition: Curves[]; inPosition: Curves[]} = {
  outOfPosition: [
    {
      steady: [0, 0, 0, 0.09, 0.28, 0.48, 0.69, 0.85, 0.97, 1.12, 1.34],
      swinging: [0.2, 0.29, 0.32, 0.32, 0.32, 0.43, 0.57, 0.76, 0.96, 1.15, 1.33],
    },
    {
      steady: [0, 0, 0, 0.01, 0.15, 0.34, 0.58, 0.8, 1.12, 1.38, 1.65],
      swinging: [0.23, 0.33, 0.41, 0.47, 0.47, 0.49, 0.62, 0.86, 1.22, 1.59, 1.91],
    },
    {
      steady: [0, 0, 0, 0, 0.03, 0.17, 0.43, 0.72, 1.23, 1.73, 2.15],
      swinging: [0.19, 0.34, 0.46, 0.57, 0.66, 0.92, 1.15, 1.29, 1.44, 1.58, 1.71],
    },
    {
      steady: [0, 0, 0, 0, 0.04, 0.24, 0.49, 0.74, 1.12, 1.52, 2.09],
      swinging: [0.17, 0.36, 0.54, 0.67, 0.7, 0.76, 0.91, 1.14, 1.42, 1.71, 1.97],
    },
  ],
  inPosition: [
    {
      steady: [0, 0.01, 0.07, 0.12, 0.26, 0.46, 0.67, 0.88, 1.03, 1.14, 1.29],
      swinging: [0.05, 0.17, 0.28, 0.3, 0.45, 0.52, 0.57, 0.67, 0.84, 1.03, 1.23],
    },
    {
      steady: [0.03, 0.03, 0.03, 0.08, 0.12, 0.31, 0.54, 0.76, 1.05, 1.34, 1.53],
      swinging: [0.23, 0.34, 0.44, 0.53, 0.66, 0.84, 0.94, 0.94, 0.94, 1.01, 1.1],
    },
    {
      steady: [0, 0, 0, 0, 0, 0.22, 0.5, 0.81, 1.11, 1.47, 1.89],
      swinging: [0.41, 0.52, 0.61, 0.77, 0.81, 0.81, 0.81, 0.81, 0.87, 1.1, 1.39],
    },
    {
      steady: [0, 0, 0, 0, 0.01, 0.19, 0.49, 0.77, 1.06, 1.43, 1.96],
      swinging: [0.33, 0.47, 0.61, 0.78, 0.98, 1.11, 1.2, 1.2, 1.27, 1.5, 1.79],
    },
  ],
};
/** no real hand is a purer draw than this */
const MOST_SWING = 0.6;
/** plain equity's part in the answer: the turns behind the table used one bet size and were solved only roughly, and both
    punish middling hands too much (solved six times as long, hands with 30 to 55% equity win 2 to 8% of the pot more) */
const PLAIN = 0.35;

const along = (curve: number[], equity: number) => {
  const at = Math.min(9, Math.floor(equity * 10));
  const part = equity * 10 - at;
  return curve[at] * (1 - part) + curve[at + 1] * part;
};

/** `swing`: 0 for a settled hand to 1 for a pure draw. `behind`: the money left, in pots. */
export function realizedShare(equity: number, swing: number, inPosition: boolean, behind: number): number {
  if (behind <= 0) return equity;
  // the solver's equities are off by a hair where cards block each other
  equity = Math.min(1, Math.max(0, equity));
  const table = inPosition ? TABLES.inPosition : TABLES.outOfPosition;
  // a hand that needs two good cards swings as much as a flush draw, but is hardly worth drawing with: below a gutshot's
  // equity the swing counts for less and less
  const bend = Math.min(MOST_SWING, swing) * Math.min(1, Math.max(0, (equity - 0.08) / 0.12));
  const share = (row: number) =>
    PLAIN * equity +
    (1 - PLAIN) * (along(table[row].steady, equity) * (1 - bend) + along(table[row].swinging, equity) * bend);
  if (behind <= DEPTHS[0]) {
    const part = behind / DEPTHS[0];
    return equity * (1 - part) + share(0) * part;
  }
  for (let row = 1; row < DEPTHS.length; row++)
    if (behind <= DEPTHS[row]) {
      const part = Math.log(behind / DEPTHS[row - 1]) / Math.log(DEPTHS[row] / DEPTHS[row - 1]);
      return share(row - 1) * (1 - part) + share(row) * part;
    }
  return share(DEPTHS.length - 1);
}
