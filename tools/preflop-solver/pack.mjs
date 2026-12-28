// Turns solver output into src/preflop/data.ts: groups the solver's decisions under the keys of src/preflop/spot.ts
// (averaging over details such as which seat called), cleans rounding noise and packs the result.
//   node tools/preflop-solver/pack.mjs <players>:<file.jsonl>[:<variant>][@<stack>] ...
// Stacks other than 100 big blinds put their keys behind the stack: "20/v78".
// Variants B and S hold the runs where the first raise is larger or smaller than usual; their keys end in "+" and "-".
// Variant L takes only limped pots.
import {Buffer} from 'node:buffer';
import process from 'node:process';
import {createReadStream, writeFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {gzipSync} from 'node:zlib';
import {keyOf, situation} from '../../src/preflop/spot.ts';
import {equity, HANDS, smooth} from './smooth.mjs';

const groups = new Map();

function parse(history, players, stack) {
  const actions = [];
  const live = Array(players).fill(true);
  const allIn = Array(players).fill(false);
  let seat = players - 1;
  let bet = 1;
  for (const token of history ? history.split(',') : []) {
    do seat = (seat + 1) % players;
    while (!live[seat] || allIn[seat]);
    if (token === 'f') actions.push({seat, type: 'fold', to: 0});
    else if (token === 'x') actions.push({seat, type: 'check', to: bet});
    else if (token === 'c') actions.push({seat, type: 'call', to: bet});
    else actions.push({seat, type: 'raise', to: (bet = Number(token.slice(1)))});
    if (token === 'f') live[seat] = false;
    else if (bet >= stack && token !== 'x') allIn[seat] = true;
  }
  return actions;
}

for (const arg of process.argv.slice(2)) {
  const [run, stackText = '100'] = arg.split('@');
  const stack = Number(stackText);
  const [playersText, file, variant] = run.split(':');
  const players = Number(playersText);
  for await (const line of createInterface({input: createReadStream(file)})) {
    const node = JSON.parse(line);
    const limped = node.h.replace(/^(f,)*/, '').startsWith('c');
    if (((variant === 'B' || variant === 'S') && limped) || (variant === 'L' && !limped)) continue;
    const spot = situation(players, node.who, Array(players).fill(stack), parse(node.h, players, stack));
    let key = keyOf(spot);
    // against an all-in from a shorter stack the coach works out the price of the call itself
    if (!key || (stack < 100 && spot.jam)) continue;
    const kind = key.replace('H', '')[0];
    if (variant === 'B') {
      if (!'vts'.includes(kind) || spot.sizes[0] < 3.5) continue;
      key += '+';
    }
    if (variant === 'S') {
      if (!'vtscf'.includes(kind) || spot.sizes[0] > 3) continue;
      key += '-';
    }
    // the main run and the limp run both hold no key twice: limps by others than the small blind exist only in the latter
    const n = node.to.length;
    const canFold = node.to[0] === 0;
    const passive = canFold ? 1 : 0;
    const hasPassive = node.to[passive] === spot.bet;
    // the solver's tree drops some calls behind several players; the coach then uses the closest situation that has them
    if (!hasPassive && kind !== 'o') continue;
    const firstRaise = passive + (hasPassive ? 1 : 0);
    if (stack < 100) key = `${stack}/${key}`;
    if (!groups.has(key))
      groups.set(key, {
        w: new Float64Array(HANDS),
        c: new Float64Array(HANDS),
        wc: new Float64Array(HANDS),
        r: new Float64Array(HANDS),
        ec: new Float64Array(HANDS),
        er: new Float64Array(HANDS),
        er2: new Float64Array(HANDS),
        j: new Float64Array(HANDS),
        bet: 0,
        pot: 0,
        to: 0,
        W: 0,
        canFold,
      });
    const g = groups.get(key);
    let nodeW = 0;
    for (let k = 0; k < HANDS; k++) {
      const w = node.w[k];
      nodeW += w;
      g.w[k] += w;
      if (hasPassive) {
        g.c[k] += w * node.s[k * n + passive];
        g.ec[k] += w * node.v[k * n + passive];
        g.wc[k] += w;
      }
      for (let a = firstRaise; a < n; a++) g.r[k] += w * node.s[k * n + a];
      if (firstRaise < n) {
        g.er[k] += w * node.v[k * n + firstRaise];
        const last = w * node.v[k * n + n - 1];
        g.er2[k] += last;
        if (n - firstRaise > 1) g.j[k] += w * node.s[k * n + n - 1];
      }
    }
    if (n > firstRaise) g.to += nodeW * node.to[firstRaise];
    g.bet += nodeW * spot.bet;
    g.pot += nodeW * spot.pot;
    g.W += nodeW;
  }
}

// pairs hand by hand from the bottom up, the suited version of each offsuit hand, and big kickers
const BETTER = [];
for (let rank = 11; rank >= 0; rank--) BETTER.push([rank * 14, (rank + 1) * 14]);
for (let kicker = 3; kicker >= 1; kicker--)
  for (let top = 0; top < kicker; top++) {
    BETTER.push([kicker * 13 + top, (kicker + 1) * 13 + top]);
    BETTER.push([top * 13 + kicker, top * 13 + kicker + 1]);
  }
for (let high = 0; high < 13; high++)
  for (let low = high + 1; low < 13; low++) BETTER.push([high * 13 + low, low * 13 + high]);

// With fewer samples a hand than this, the coach calls the play an estimate: at 1000, three runs gave a big blind behind a
// raise and two callers 15% to 25% of its hands to play...
const SETTLED = 4000;
// ...and with fewer than this leaves out an unusual open: the well-sampled normal open stretched by pot odds is better
const USABLE = 250;
const isRare = (g, samples) => g.W < samples * HANDS;
const keys = [...groups.keys()].filter((key) => !/[+-]$/.test(key) || !isRare(groups.get(key), USABLE)).sort();
const meta = [];
const freq = new Uint8Array(keys.length * HANDS);
const values = new Uint8Array(keys.length * HANDS * 2);
const code = (ev) => 128 + Math.max(-127, Math.min(127, Math.round(Math.sign(ev) * Math.sqrt(Math.abs(ev)) * 12)));
keys.forEach((key, i) => {
  const g = groups.get(key);
  const [bet, pot, to] = [g.bet / g.W, g.pot / g.W, g.to / g.W];
  meta.push(`${key} ${+bet.toFixed(1)} ${+pot.toFixed(1)} ${+to.toFixed(1)} ${isRare(g, SETTLED) ? 1 : 0}`);
  const visits = Array.from(g.w, (w) => Math.max(0.5, w));
  // how much one sampled result varies, given what is at stake; measured on well-visited situations
  const stakes = [pot + bet, Math.max(to, bet)];
  const spread = stakes.map((stake) => Math.min(90, 2.2 * stake));
  const measured = [
    visits.map((w, k) => g.ec[k] / w),
    // a hand that prefers the all-in 4-bet reports its value
    visits.map((w, k) => (g.j[k] > 0.5 * g.r[k] ? g.er2[k] : g.er[k]) / w),
  ];
  const offered = [g.wc.some((w) => w > 0), to > 0];
  const steady = measured.map((y, a) =>
    offered[a]
      ? smooth(
          y,
          visits.map((w) => spread[a] ** 2 / w),
          0.08 * stakes[a],
        )
      : y,
  );
  const mixes = [];
  for (let k = 0; k < HANDS; k++) {
    const w = g.w[k] || 1;
    const [evC, evR] = [steady[0][k], steady[1][k]];
    const evs = [g.canFold ? 0 : -99, offered[0] ? evC : -99, offered[1] ? evR : -99];
    const top = Math.max(...evs);
    const raw = [evs[0], offered[0] ? measured[0][k] : -99, offered[1] ? measured[1][k] : -99];
    const rawTop = Math.max(...raw);
    // with few visits the solver's own mix is unsettled, so lean on the steadied values instead
    const doubt = spread[1] / Math.sqrt(visits[k]) / 2;
    const own = visits[k] / (visits[k] + 3000);
    const soft = evs.map((ev) => Math.exp((ev - top) / (0.1 + 0.25 * doubt)));
    const total = soft.reduce((a, b) => a + b);
    const mix = [Math.max(0, 1 - g.c[k] / w - g.r[k] / w), g.c[k] / w, g.r[k] / w];
    mixes[k] = mix
      .map((x, a) => own * x + ((1 - own) * soft[a]) / total)
      // drop traces, and plays clearly worse than the best one both as measured and as steadied
      .map((x, a) => {
        // (aces over a limper win 13.7 or 13.8 whichever way they are played: that is no difference)
        const margin = 0.1 + Math.min(0.6, 2 * doubt) + 0.02 * Math.max(0, top);
        return (evs[a] < top - margin && raw[a] < rawTop - margin) || x < 0.08 ? 0 : x;
      });
    // the solver's habit and its latest measurements disagree outright: believe the measurements
    if (mixes[k].every((x) => x === 0)) mixes[k] = soft;
    const sum = mixes[k].reduce((a, b) => a + b);
    mixes[k] = mixes[k].map((x) => x / sum);
  }
  // a hand that beats another in every way never folds more than it does: the gap goes to its better other play
  for (const [better, worse] of BETTER) {
    const extra = mixes[better][0] - mixes[worse][0];
    if (extra <= 0) continue;
    mixes[better][0] -= extra;
    mixes[better][offered[1] && (!offered[0] || steady[1][better] > steady[0][better]) ? 2 : 1] += extra;
    // and what it gains by playing is at least as much
    for (const a of [0, 1])
      if (offered[a]) steady[a][better] = Math.max(steady[a][better], Math.min(steady[a][worse], 1));
  }
  for (let k = 0; k < HANDS; k++) {
    const [, c, r] = mixes[k];
    const [evC, evR] = [steady[0][k], steady[1][k]];
    const nr = Math.round(r * 15);
    const nc = Math.min(15 - nr, Math.round(c * 15));
    freq[i * HANDS + k] = nr * 16 + nc;
    values[(i * 2 + 1) * HANDS + k] = code(Math.max(-3, evC));
    values[i * 2 * HANDS + k] = code(Math.max(-3, evR));
  }
});

const eq = [];
for (let a = 0; a < HANDS; a++) for (let b = 0; b < a; b++) eq.push(Math.round(equity[a * HANDS + b] * 255));
const b64 = (a) => Buffer.from(a).toString('base64');
const out = `/* Generated by tools/preflop-solver/pack.mjs; do not edit. Solved for this app: no rake, no ante.
   META: key (with the stack in front, unless it is 100 big blinds), bet faced, pot, raise size, 1 if rarely met. FREQ: per key and hand, sixteenths of raise and
   call. VALUES: raise then call, big blinds against folding. EQUITY: hand class a against each earlier class b. */
export const META =
  '${meta.join(',')}';
export const FREQ =
  '${b64(freq)}';
export const VALUES =
  '${b64(values)}';
export const EQUITY =
  '${b64(eq)}';
`;
writeFileSync(new URL('../../src/preflop/data.ts', import.meta.url), out);
console.log(
  `${keys.length} situations, ${Math.round(out.length / 1024)} KB, ${Math.round(gzipSync(out, {level: 9}).length / 1024)} KB gzipped`,
);
