/* Dollars as the chips of a real $1/$2 table: $1 white, $5 red, $25 green, $100 black. Pure. */

export const CHIP_VALUES = [100, 25, 5, 1] as const;
export type ChipValue = (typeof CHIP_VALUES)[number];
export interface ChipColumn {
  value: ChipValue;
  count: number;
}

/** chips that make `amount`, biggest first: a bet, the pot. Nobody plays $1/$2 with many blacks, so $200 is pushed in as
    a stack of green */
export function chipsFor(amount: number): ChipColumn[] {
  const blacks = Math.max(0, Math.floor(Math.round(amount) / 100) - 2);
  let left = Math.round(amount) - blacks * 100;
  return CHIP_VALUES.map((value) => {
    const count = value === 100 ? blacks : Math.floor(left / value);
    if (value !== 100) left -= count * value;
    return {value, count};
  });
}

/** the chips a player keeps in front of them: mostly red, a few white, green and black once there are plenty */
export function chipsBehind(amount: number): ChipColumn[] {
  const whole = Math.round(amount);
  const ones = (whole % 5) + (whole >= 10 ? 5 : 0);
  const rest = whole - ones;
  const reds = rest <= 100 ? rest / 5 : (rest % 25) / 5 + 15;
  const bigger = rest - reds * 5;
  const greens = bigger <= 200 ? bigger / 25 : (bigger % 100) / 25 + 4;
  return [
    {value: 100, count: (bigger - greens * 25) / 100},
    {value: 25, count: greens},
    {value: 5, count: reds},
    {value: 1, count: ones},
  ];
}

export const chipCount = (columns: ChipColumn[]) => columns.reduce((sum, {count}) => sum + count, 0);

/** stood up as columns of at most `tallest` chips of one color; small bets make one mixed column. Past `most` columns the
    smallest chips are left out: the amount is written next to them. */
export function stacked(chips: ChipColumn[], tallest: number, most: number): ChipValue[][] {
  const all = chips.flatMap(({value, count}) => Array.from({length: count}, () => value));
  if (all.length <= tallest) return all.length ? [all] : [];
  return chips
    .flatMap(({value, count}) =>
      Array.from({length: Math.ceil(count / tallest)}, (_, i) =>
        Array.from({length: Math.min(tallest, count - i * tallest)}, () => value),
      ),
    )
    .slice(0, most);
}
