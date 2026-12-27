/* The amounts players put out at a $1/$2 table: white $1 chips up to $10, then $12 and $15, red $5 chips up to $100 and
   tens after that. Pure. */
const stepFrom = (stop: number) => (stop >= 100 ? 10 : stop >= 15 ? 5 : stop === 12 ? 3 : stop === 10 ? 2 : 1);
/** the last such amount up to this one */
function stopBelow(amount: number): number {
  if (amount >= 10 && amount < 15) return amount < 12 ? 10 : 12;
  const step = stepFrom(amount);
  return Math.floor(amount / step) * step;
}

/** the next such amount up or down from a whole number of dollars */
export function nextChips(amount: number, direction: 1 | -1): number {
  if (direction < 0) return stopBelow(amount - 1);
  const stop = stopBelow(amount);
  return stop + stepFrom(stop);
}

/** the nearest such amount, never under `least` (the smallest legal bet, whole dollars) */
export function roundToChips(amount: number, least = 1): number {
  if (amount <= least) return stopBelow(least) === least ? least : nextChips(least, 1);
  const [low, high] = [stopBelow(amount), nextChips(amount, 1)];
  return low >= least && amount - low <= high - amount ? low : high;
}
