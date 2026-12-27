/* The amounts players put out at a $1/$2 table: a few white $1 chips on small bets, red $5 chips after that. Pure. */
const STOPS = [
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15],
  ...Array.from({length: 17}, (_, i) => 20 + 5 * i),
  ...Array.from({length: 10}, (_, i) => 110 + 10 * i),
];

/** the nearest such amount, never under `least` (the smallest legal bet) */
export function roundToChips(amount: number, least = 1): number {
  const stops = STOPS.filter((stop) => stop >= least);
  return stops.length ? stops.reduce((a, b) => (Math.abs(b - amount) < Math.abs(a - amount) ? b : a)) : least;
}

/** the next such amount up or down */
export function nextChips(amount: number, direction: 1 | -1): number {
  const next = direction > 0 ? STOPS.find((stop) => stop > amount) : STOPS.findLast((stop) => stop < amount);
  return next ?? amount;
}
