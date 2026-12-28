/* Looks up the solved play for a preflop situation, and stretches it to raise sizes and lines that were not solved. */
import {roundToChips} from '../model/chips.ts';
import {FREQ, META, VALUES} from './data.ts';
import {bytes, combos, equityAgainst, equityAgainstAll, HANDS} from './equity.ts';
import {ALL_IN_OR_FOLD, allInOrFold} from './short.ts';
import {keyOf, situation, type PreflopAction, type Situation} from './spot.ts';

export type Source = 'solved' | 'adjusted' | 'estimated';

const freq = bytes(FREQ);
const values = bytes(VALUES);

interface Entry {
  row: number;
  bet: number;
  pot: number;
  to: number;
  /** the solver met this situation too rarely to call it solved */
  rare: boolean;
}
/** the solved situations for each stack size, in big blinds */
const tables = new Map<number, Map<string, Entry>>();
META.split(',').forEach((line, row) => {
  const [name, bet, pot, to, rare] = line.split(' ');
  const [key, depth = '100'] = name.split('/').reverse();
  if (!tables.has(+depth)) tables.set(+depth, new Map());
  tables.get(+depth)!.set(key, {row, bet: Number(bet), pot: Number(pot), to: Number(to), rare: rare === '1'});
});
const DEPTHS = [...tables.keys()];
/** how many times one stack is the other */
const apart = (a: number, b: number) => Math.max(a / b, b / a);
/** the solved stack size closest to this one */
export const depthFor = (stack: number) => DEPTHS.reduce((a, b) => (apart(b, stack) < apart(a, stack) ? b : a));
/** close enough to a solved stack size for its play to hold */
export const isSolvedStack = (stack: number) => apart(stack, depthFor(stack)) < 1.26;
/** the first raise the main table of a stack size was solved for: 5 big blinds as in live games, or half that when short */
const usualOpen = (players: number, depth: number) => (players === 2 || depth <= 28 ? 2.5 : 5);

/** the others who are in the pot, the last raiser first; blinds yet to act are not counted */
export function opponentsIn(s: Situation): number[] {
  const inPot = s.live.flatMap((live, seat) => (live && s.acted[seat] && seat !== s.seat ? [seat] : []));
  const raiser = s.raisers.at(-1);
  return raiser === undefined ? inPot : [raiser, ...inPot.filter((seat) => seat !== raiser)];
}

const everything = new Float32Array(HANDS).fill(1);
/** 0 for the worst starting hand to 1 for the best, by equity against any hand with credit for suits and connections */
export const strength = (() => {
  const score = Array.from({length: HANDS}, (_, k) => {
    const [high, low] = [Math.min(Math.floor(k / 13), k % 13), Math.max(Math.floor(k / 13), k % 13)];
    const suited = k % 13 > Math.floor(k / 13);
    return (
      equityAgainst(k, everything) + (suited ? 0.04 : 0) + (high !== low ? Math.max(0, 4 - (low - high)) * 0.01 : 0)
    );
  });
  const order = [...score.keys()].sort((a, b) => score[a] - score[b]);
  const rank = new Float32Array(HANDS);
  let below = 0;
  for (const k of order) {
    rank[k] = (below + combos(k) / 2) / 1326;
    below += combos(k);
  }
  return rank;
})();

/** what every hand class does in one situation; values are big blinds compared with folding */
export interface Strategy {
  source: Source;
  key: string | null;
  fold: Float32Array;
  passive: Float32Array;
  raise: Float32Array;
  passiveValue: Float32Array;
  raiseValue: Float32Array;
  /** the raise to make, as a total bet; 0 when raising is not possible */
  raiseTo: number;
}

const blank = (): Omit<Strategy, 'source' | 'key' | 'raiseTo'> => ({
  fold: new Float32Array(HANDS),
  passive: new Float32Array(HANDS),
  raise: new Float32Array(HANDS),
  passiveValue: new Float32Array(HANDS),
  raiseValue: new Float32Array(HANDS),
});

const decode = (code: number) => Math.sign(code - 128) * ((code - 128) / 12) ** 2;
function read(entry: Entry) {
  const out = blank();
  const at = entry.row * HANDS;
  for (let k = 0; k < HANDS; k++) {
    out.raise[k] = (freq[at + k] >> 4) / 15;
    out.passive[k] = (freq[at + k] & 15) / 15;
    out.fold[k] = Math.max(0, 1 - out.raise[k] - out.passive[k]);
    out.raiseValue[k] = decode(values[at * 2 + k]);
    out.passiveValue[k] = decode(values[at * 2 + HANDS + k]);
  }
  return out;
}

const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x));
/** big blinds that make an amount players put out, at two dollars a blind */
const chips = (x: number, least = 1) => roundToChips(x * 2, Math.ceil(least * 2)) / 2;

/** the solved entries to try for a key, best match first */
function* candidates(key: string): Generator<string> {
  yield key;
  const table = key.startsWith('H') ? 'H' : '';
  const kind = key[table.length];
  const seats = key.slice(table.length + 1);
  const fewer = seats.slice(0, -1);
  if (kind === 'l' || kind === 'v')
    for (let n = Number(seats.at(-1)) - 1; n >= 0; n--) yield `${table}${kind}${fewer}${n}`;
  if ('ijtTs'.includes(kind)) yield `${table}${kind}${fewer}${1 - Number(seats.at(-1))}`;
  if (kind === 'j') yield `${table}v${fewer}1`;
  if (kind === 'T') yield `${table}t${fewer}0`;
  if (kind === 'T' || kind === 't') yield `${table}t${seats[1] < seats[0] ? seats[1] + seats[0] : fewer}0`;
  if (kind === 'F') yield `${table}f${seats}`;
}

/** moves solved play to a bigger or smaller bet: a call keeps its share of the pot but costs more or less */
function resize(solved: ReturnType<typeof read>, entry: Entry, s: Situation, bet: number, pot: number) {
  const mine = s.bets[s.seat];
  const change = (bet - entry.bet) / entry.bet;
  if (Math.abs(change) < 0.08) return solved;
  const trust = clamp(1 - Math.abs(change) / 0.5, 0, 1);
  const [oldCost, newCost] = [entry.bet - mine, bet - mine];
  const out = blank();
  for (let k = 0; k < HANDS; k++) {
    const share = (solved.passiveValue[k] + oldCost) / (entry.pot + oldCost);
    const call = Math.max(-newCost, share * (pot + newCost) - newCost);
    const raise = solved.raiseValue[k] - 0.1 * Math.abs(bet - entry.bet);
    out.passiveValue[k] = call;
    out.raiseValue[k] = raise;
    // near-ties stay mixed; clear differences become pure
    const best = Math.max(0, call, raise);
    const weights = [0, call, raise].map((value) => Math.exp((value - best) / 0.12));
    const sum = weights[0] + weights[1] + weights[2];
    out.fold[k] = trust * solved.fold[k] + ((1 - trust) * weights[0]) / sum;
    out.passive[k] = trust * solved.passive[k] + ((1 - trust) * weights[1]) / sum;
    out.raise[k] = trust * solved.raise[k] + ((1 - trust) * weights[2]) / sum;
  }
  return out;
}

function blend(a: ReturnType<typeof read>, b: ReturnType<typeof read>, share: number) {
  const out = blank();
  for (const field of ['fold', 'passive', 'raise', 'passiveValue', 'raiseValue'] as const)
    for (let k = 0; k < HANDS; k++) out[field][k] = a[field][k] * (1 - share) + b[field][k] * share;
  return out;
}

/** no solved situation is close: call on price and equity, raise only when well ahead of what the raiser shows */
function estimate(s: Situation, stacks: number[], actions: PreflopAction[]): Strategy {
  const out = blank();
  const mine = s.bets[s.seat];
  const cost = Math.min(s.bet, stacks[s.seat]) - mine;
  const ranges = opponentsIn(s).map((seat) => rangeOf(s.players, stacks, actions, seat));
  const canRaise = s.bet < stacks[s.seat] && !s.jam;
  const after = Math.max(1, stacks[s.seat] - s.bet) / Math.max(1, s.pot + cost);
  // out of position with money behind, a hand wins less than its raw equity
  const realized = s.jam || after < 0.3 ? 1 : s.seat >= s.players - 2 ? 0.8 : 0.9;
  // a normal-sized raise early on; once two raises are in, the stacks are committed
  const normal = [
    (s.players > 2 ? 5 : 3) + s.limpers.length + (s.seat >= s.players - 2 ? 1 : 0),
    s.bet * (4 + s.callers.length),
  ][s.raisers.length];
  const raiseTo = !canRaise ? 0 : !normal || normal > 0.4 * stacks[s.seat] ? stacks[s.seat] : chips(normal);
  const raiseCost = raiseTo - mine;
  for (let k = 0; k < HANDS; k++) {
    const equity = equityAgainstAll(k, ranges);
    const call = equity * realized * (s.pot + cost) - cost;
    // a quarter of the time everyone folds; otherwise the better part of their hands calls
    const called = 0.85 * equity * realized * (s.pot + 2 * raiseCost - cost) - raiseCost;
    const raise = canRaise ? 0.25 * s.pot + 0.75 * called : -99;
    out.passiveValue[k] = call;
    out.raiseValue[k] = Math.max(-raiseCost, raise);
    const best = Math.max(0, call, raise);
    const weights = [0, call, raise].map((value) => Math.exp((value - best) / 0.25));
    const sum = weights[0] + weights[1] + weights[2];
    out.fold[k] = weights[0] / sum;
    out.passive[k] = weights[1] / sum;
    out.raise[k] = weights[2] / sum;
  }
  return {...out, source: 'estimated', key: null, raiseTo};
}

/** too few chips to raise and fold later: all in, unless a call or a check is worth more */
function short(s: Situation, stacks: number[], actions: PreflopAction[]): Strategy {
  const firstIn = !s.raisers.length && !s.limpers.length;
  const others = s.live.flatMap((live, seat) => (live && seat !== s.seat ? [seat] : []));
  const allIn = allInOrFold(
    s,
    stacks,
    others.map((seat) => ({seat, range: s.acted[seat] ? rangeOf(s.players, stacks, actions, seat) : everything})),
  );
  const out = estimate(s, stacks, actions);
  for (let k = 0; k < HANDS; k++) {
    const raise = (out.raiseValue[k] = allIn[k]);
    // calling just the blind leaves the same choice for later, against more players
    if (firstIn || (!s.raisers.length && s.seat < s.players - 2)) out.passiveValue[k] = Math.min(-0.1, raise);
    const best = Math.max(0, out.passiveValue[k], raise);
    const weights = [0, out.passiveValue[k], raise].map((value) => Math.exp((value - best) / 0.02));
    const sum = weights[0] + weights[1] + weights[2];
    out.fold[k] = weights[0] / sum;
    out.passive[k] = weights[1] / sum;
    out.raise[k] = weights[2] / sum;
  }
  return {...out, source: firstIn ? 'solved' : 'estimated', raiseTo: stacks[s.seat]};
}

// each range asks for the strategies behind every earlier action, so one hand looks up the same few again and again
const recent = new Map<string, Strategy>();
export function strategyFor(players: number, seat: number, stacks: number[], actions: PreflopAction[]): Strategy {
  const id = `${players}/${seat}/${stacks}/${actions.map((a) => a.seat + a.type + a.to)}`;
  let play = recent.get(id);
  if (!play) {
    play = capped(compute(players, seat, stacks, actions), situation(players, seat, stacks, actions), stacks);
    if (recent.size > 300) recent.clear();
    recent.set(id, play);
  }
  return play;
}

/** values solved for deep stacks can pass what short ones hold: nothing wins more than the pot at once, or its share of
    the pot with everyone all in */
function capped(play: Strategy, s: Situation, stacks: number[]): Strategy {
  const all = s.live.reduce(
    (sum, live, i) => sum + (live && i !== s.seat ? Math.max(0, Math.min(stacks[i], stacks[s.seat]) - s.bets[i]) : 0),
    s.pot,
  );
  for (let k = 0; k < HANDS; k++) {
    const most = Math.max(s.pot, equityAgainst(k, everything) * all);
    play.passiveValue[k] = Math.min(most, play.passiveValue[k]);
    play.raiseValue[k] = Math.min(most, play.raiseValue[k]);
  }
  return play;
}

function compute(players: number, seat: number, stacks: number[], actions: PreflopAction[]): Strategy {
  const s = situation(players, seat, stacks, actions);
  if (!s.jam && stacks[seat] <= ALL_IN_OR_FOLD && s.bet < stacks[seat]) return short(s, stacks, actions);
  const key = keyOf(s);
  const depth = depthFor(stacks[seat]);
  const table = tables.get(depth)!;
  // after an unusual open some lines exist that the normal one never reaches: its next raise is already all in
  const odd = (s.sizes[0] ?? 0) < 4 ? '-' : '+';
  const found = key ? [...candidates(key)].find((k) => table.has(k) || table.has(k + odd)) : undefined;
  // an all-in is a different question from a normal raise: it is solved only as a fourth or fifth bet
  if (!found || (s.jam && !/^H?[Fp]/.test(found))) return estimate(s, stacks, actions);
  const foundKey = table.has(found) ? found : found + odd;
  let entry = table.get(foundKey)!;
  let solved = read(entry);
  let source: Source = entry.rare ? 'estimated' : found === key ? 'solved' : 'adjusted';
  const {bet, pot} = s;
  const openOf = (k: string, e: Entry) => solvedOpen(k, e, usualOpen(players, depth));
  const usual = openOf(foundKey, entry);
  const otherKey = found + (s.sizes[0] < usual ? '-' : '+');
  const other = table.get(otherKey);
  if (other && otherKey !== foundKey) {
    // two solved opening sizes: interpolate between them, and stretch the nearer one beyond that
    const share = clamp((s.sizes[0] - usual) / (openOf(otherKey, other) - usual), 0, 1);
    solved = blend(solved, read(other), share);
    entry = {
      row: 0,
      rare: entry.rare,
      bet: mix(entry.bet, other.bet, share),
      pot: mix(entry.pot, other.pot, share),
      to: mix(entry.to, other.to, share),
    };
    if (source === 'solved' && share > 0 && share < 1) source = 'adjusted';
  }
  if (Math.abs(bet - entry.bet) / entry.bet >= 0.08 && source === 'solved') source = 'adjusted';
  // facing an all-in the solved price is exact, so only the pot differs
  if (!s.jam) solved = resize(solved, entry, s, bet, pot);
  // more callers than any solved situation has: each adds a bet to win and takes a slice of the pot share
  const extra = found.includes('v') && !s.jam ? s.callers.length - Number(found.at(-1)) : 0;
  if (extra > 0) {
    if (source === 'solved') source = 'adjusted';
    const cost = bet - s.bets[seat];
    for (let k = 0; k < HANDS; k++) {
      const share = (solved.passiveValue[k] + cost) / (pot - extra * bet + cost);
      const kept = share * (SUITED_OR_PAIR(k) ? 0.93 : 0.85) ** extra;
      solved.passiveValue[k] = Math.max(-cost, kept * (pot + cost) - cost);
    }
  }
  // the raise grows with the bet it answers
  let to = entry.to * (s.raisers.length ? bet / entry.bet : 1);
  if (!s.raisers.length && s.limpers.length) to += s.limpers.length - Number(found.at(-1));
  const lastRaise = bet - (s.sizes.at(-2) ?? 1);
  const stack = stacks[seat];
  to = chips(to, bet + Math.max(1, lastRaise));
  if (entry.to === 0 || s.jam || bet >= stack) to = 0;
  if (to > 0.4 * stack) {
    // all in against the usual raise; a smaller one still leaves room for a normal re-raise
    const normal = chips(bet * (4 + s.callers.length));
    to = s.raisers.length === 1 && normal <= 0.4 * stack ? normal : stack;
  }
  if (stacks.some((x, i) => s.live[i] && !isSolvedStack(x))) source = 'estimated';
  else if (source === 'solved' && stacks.some((x, i) => s.live[i] && apart(x, depth) > 1.05)) source = 'adjusted';
  // pots with three or four players are played out too coarsely to call solved
  if (s.callers.length > 1) source = 'estimated';
  // no play that costs clearly more than the best one survives the stretching
  for (let k = 0; k < HANDS; k++) {
    const raise = to ? solved.raiseValue[k] : -Infinity;
    const best = Math.max(s.bet > s.bets[seat] ? 0 : -Infinity, solved.passiveValue[k], raise);
    // values are stored in steps that grow with them (see decode): one step apart is no difference
    const least = best - 0.6 - Math.sqrt(Math.max(0, best)) / 6;
    if (solved.passiveValue[k] < least && s.raisers.length) solved.passive[k] = 0;
    if (raise < least) solved.raise[k] = 0;
    if (best > 0.6) solved.fold[k] = 0;
    const total = solved.fold[k] + solved.passive[k] + solved.raise[k];
    if (total) for (const play of [solved.fold, solved.passive, solved.raise]) play[k] /= total;
    else (best === raise ? solved.raise : best === 0 ? solved.fold : solved.passive)[k] = 1;
  }
  return {...solved, source, key: found, raiseTo: to};
}

const SUITED_OR_PAIR = (k: number) => k % 13 >= Math.floor(k / 13);
const mix = (a: number, b: number, share: number) => a * (1 - share) + b * share;
/** the first raise an entry was solved for: the bet itself, or for later raises the size of its run */
function solvedOpen(key: string, entry: Entry, usual: number): number {
  if (/^H?v/.test(key)) return entry.bet;
  if (key.startsWith('H')) return key.endsWith('+') ? 4.5 : usual;
  const open = key.endsWith('-') ? 2.5 : key.endsWith('+') ? 5 : usual;
  return open < 5 && /^[tf]7/.test(key) ? 3 : open;
}

/** the chance that a seat plays each hand class the way it has so far, never all zero */
export function rangeOf(players: number, stacks: number[], actions: PreflopAction[], seat: number): Float32Array {
  const range = new Float32Array(HANDS).fill(1);
  actions.forEach((action, i) => {
    if (action.seat !== seat) return;
    const play = strategyFor(players, seat, stacks, actions.slice(0, i));
    // real opponents, and the app's own characters, stray from solved play: leave room for any reasonable hand
    const stray = 0.15;
    for (let k = 0; k < HANDS; k++) {
      const top = strength[k];
      let solved = action.type === 'raise' ? play.raise[k] : action.type === 'fold' ? play.fold[k] : play.passive[k];
      let loose =
        action.type === 'raise'
          ? top ** 6
          : action.type === 'call'
            ? top ** 1.5
            : action.type === 'check'
              ? 1
              : 1 - top;
      if (action.type === 'raise' && play.raiseTo && action.to > play.raiseTo * 1.8) {
        // a huge raise shows a stronger, narrower range than a normal one
        const narrow = 1 / (1 + Math.exp((1 - clamp(1.8 * (play.raiseTo / action.to), 0.06, 1) * 0.9 - top) / 0.02));
        solved *= narrow;
        loose *= narrow;
      }
      if (action.type === 'call' && play.key && /^o/.test(play.key) && players > 2) loose = LIMP(k);
      range[k] *= (1 - stray) * solved + stray * loose;
    }
  });
  const peak = Math.max(...range);
  if (!(peak > 0)) return new Float32Array(HANDS).fill(1);
  return range.map((x) => x / peak);
}
/** who limps: playable hands that did not raise */
const LIMP = (k: number) => {
  const top = strength[k];
  return top > 0.93 ? 0.15 : top > 0.8 ? 0.6 : top > 0.45 ? 1 : 0.25 * top;
};
