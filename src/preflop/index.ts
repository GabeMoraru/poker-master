/* The coach before the flop: what balanced play does with a hand, what each choice is worth and why, for 2 to 9 seats.
   The numbers come from tools/preflop-solver, which plays the whole game against itself; see its README for limits. */
import {equityAgainst, equityAgainstAll} from './equity.ts';
import {explain} from './reasons.ts';
import {situation, type PreflopSpot} from './spot.ts';
import {opponentsIn, rangeOf, strategyFor, type Source} from './strategy.ts';

export type {PreflopAction, PreflopSpot} from './spot.ts';

export interface PreflopOption {
  type: 'fold' | 'check' | 'call' | 'raise';
  /** total bet after the action */
  to: number;
  allIn: boolean;
  /** how often balanced play picks it with this hand, 0..1 */
  freq: number;
  /** big blinds won on average compared with folding */
  ev: number;
}

export interface PreflopAdvice {
  options: PreflopOption[];
  /** index into options */
  best: number;
  label: string;
  reason: string;
  details: string[];
  source: Source;
  /** all-in equity against everyone in the pot; null when nobody is */
  equity: number | null;
  /** how many opponents that is */
  rivals: number;
}

const RANKS = 'AKQJT98765432';
/** row*13+col, ranks A to 2, suited above the diagonal */
export function handIndex(hand: string): number {
  const [a, b] = [RANKS.indexOf(hand[0]), RANKS.indexOf(hand[1])];
  const pair = a === b;
  if (a < 0 || b < 0 || (pair ? hand.length !== 2 : !/^..[so]$/.test(hand)))
    throw new Error(`handIndex: bad hand "${hand}"`);
  const [high, low] = [Math.min(a, b), Math.max(a, b)];
  return hand[2] === 's' ? high * 13 + low : low * 13 + high;
}

/** the chance that `seat` plays each hand class the way it has so far in the hand, scaled to a peak of 1 */
export function preflopRange(spot: PreflopSpot, seat: number): Float32Array {
  return rangeOf(spot.players, spot.stacks, spot.actions, seat);
}

export function advisePreflop(spot: PreflopSpot): PreflopAdvice {
  const {players, hero, stacks, actions} = spot;
  const hand = handIndex(spot.hand);
  const s = situation(players, hero, stacks, actions);
  const play = strategyFor(players, hero, stacks, actions);
  const stack = stacks[hero];
  const free = s.bet <= s.bets[hero];
  const callTo = Math.min(s.bet, stack);
  let passiveValue = play.passiveValue[hand];
  const firstIn = !s.raisers.length && !s.limpers.length;
  const limpIsSolved = players === 2 || hero === players - 2;
  // open-limping from the other seats is never part of balanced play, so its value is a rough guess below raising
  if (firstIn && !limpIsSolved)
    passiveValue = Math.min(-0.1, play.raiseValue[hand]) + 0.5 * Math.max(0, play.raiseValue[hand]);

  const rivals = opponentsIn(s);
  const ranges = rivals.map((seat) => rangeOf(players, stacks, actions, seat));
  const equity = ranges.length ? equityAgainstAll(hand, ranges) : null;
  // a hand that balanced play never gets here with has no solved answer worth trusting: hold its call to the price
  const cost = callTo - s.bets[hero];
  const hopeless = !free && equity !== null && equity < (0.65 * cost) / (s.pot + cost);
  if (hopeless) passiveValue = Math.min(passiveValue, equity * (s.pot + cost) - cost);

  const options: PreflopOption[] = [];
  if (!free)
    options.push({
      type: 'fold',
      to: s.bets[hero],
      allIn: false,
      freq: play.fold[hand] + (hopeless ? play.passive[hand] : 0),
      ev: 0,
    });
  options.push({
    type: free ? 'check' : 'call',
    to: callTo,
    allIn: callTo >= stack,
    freq: hopeless ? 0 : play.passive[hand] + (free ? play.fold[hand] : 0),
    ev: passiveValue,
  });
  if (play.raiseTo)
    options.push({
      type: 'raise',
      to: Math.min(play.raiseTo, stack),
      allIn: play.raiseTo >= stack,
      freq: play.raise[hand],
      ev: play.raiseValue[hand],
    });
  const total = options.reduce((sum, option) => sum + option.freq, 0);
  for (const option of options) option.freq = total ? option.freq / total : 1 / options.length;

  let best = 0;
  options.forEach((option, i) => {
    if (
      option.freq > options[best].freq + 1e-6 ||
      (Math.abs(option.freq - options[best].freq) <= 1e-6 && option.ev > options[best].ev)
    )
      best = i;
  });
  // hands that mix are worth the same either way; the solver's small sampling error must not rank them the other way round
  if (options[best].type === 'fold') for (const option of options) option.ev = Math.min(option.ev, 0);
  else options[best].ev = Math.max(...options.map((option) => option.ev));

  const raiser = s.raisers.at(-1);
  const rival = raiser ?? s.limpers.at(-1);
  const against = rival === undefined ? null : rangeOf(players, stacks, actions, rival);
  const width =
    against &&
    against.reduce(
      (sum, x, k) => sum + x * (Math.floor(k / 13) === k % 13 ? 6 : k % 13 > Math.floor(k / 13) ? 4 : 12),
      0,
    ) / 1326;
  return {
    options,
    best,
    ...explain({
      s,
      hand,
      options,
      best,
      equity,
      lead: against && equityAgainst(hand, against),
      rivals: rivals.length,
      width,
      stack,
      source: play.source,
    }),
    source: play.source,
    equity,
    rivals: rivals.length,
  };
}
