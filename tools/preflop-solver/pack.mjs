// Turns solver output into src/preflop/data.ts: groups the solver's decisions under the keys of src/preflop/spot.ts
// (averaging over details such as which seat called), cleans rounding noise and packs the result.
//   node tools/preflop-solver/pack.mjs <players>:<file.jsonl>[:<variant>] ...
// Variant B holds the run where the first raise is large; its keys end in "+". Variant L takes only limped pots.
import {Buffer} from 'node:buffer';
import process from 'node:process';
import {createReadStream, readFileSync, writeFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {gzipSync} from 'node:zlib';
import {keyOf, situation} from '../../src/preflop/spot.ts';

const HANDS = 169;
const groups = new Map();

function parse(history, players) {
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
    else if (bet >= 100 && token !== 'x') allIn[seat] = true;
  }
  return actions;
}

for (const arg of process.argv.slice(2)) {
  const [playersText, file, variant] = arg.split(':');
  const players = Number(playersText);
  for await (const line of createInterface({input: createReadStream(file)})) {
    const node = JSON.parse(line);
    const limped = node.h.replace(/^(f,)*/, '').startsWith('c');
    if ((variant === 'B' && limped) || (variant === 'L' && !limped)) continue;
    const spot = situation(players, node.who, Array(players).fill(100), parse(node.h, players));
    let key = keyOf(spot);
    if (!key) continue;
    if (variant === 'B') {
      if (!'vts'.includes(key[0]) || spot.sizes[0] < 3.5) continue;
      key += '+';
    }
    // the main run and the limp run both hold no key twice: limps by others than the small blind exist only in the latter
    const n = node.to.length;
    const canFold = node.to[0] === 0;
    const passive = canFold ? 1 : 0;
    const hasPassive = node.to[passive] === spot.bet;
    // the solver's tree drops some calls behind several players; the coach then uses the closest situation that has them
    if (!hasPassive && !key.replace('H', '').startsWith('o')) continue;
    const firstRaise = passive + (hasPassive ? 1 : 0);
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

const keys = [...groups.keys()].sort();
const meta = [];
const freq = new Uint8Array(keys.length * HANDS);
const values = new Uint8Array(keys.length * HANDS * 2);
const code = (ev) => 128 + Math.max(-127, Math.min(127, Math.round(Math.sign(ev) * Math.sqrt(Math.abs(ev)) * 12)));
keys.forEach((key, i) => {
  const g = groups.get(key);
  meta.push(
    `${key} ${+(g.bet / g.W).toFixed(1)} ${+(g.pot / g.W).toFixed(1)} ${+(g.to / g.W).toFixed(1)} ${g.canFold ? 1 : 0}`,
  );
  for (let k = 0; k < HANDS; k++) {
    const w = g.w[k] || 1;
    let c = g.c[k] / w;
    let r = g.r[k] / w;
    let f = Math.max(0, 1 - c - r);
    const evC = g.wc[k] ? g.ec[k] / w : 0;
    // a hand that prefers the all-in 4-bet reports its value
    const evR = g.j[k] > 0.5 * g.r[k] ? g.er2[k] / w : g.er[k] / w;
    // drop plays that measured clearly worse than the best one: leftovers from early in the run
    const margin = 0.1 + 30 / Math.sqrt(Math.max(1, g.w[k]));
    const top = Math.max(g.canFold ? 0 : -99, c > 0 ? evC : -99, r > 0 ? evR : -99);
    if (g.canFold && top > margin) f = 0;
    if (evC < top - margin) c = 0;
    if (evR < top - margin) r = 0;
    [f, c, r] = [f, c, r].map((x) => (x < 0.08 ? 0 : x));
    const sum = f + c + r || 1;
    const nr = Math.round((r / sum) * 15);
    const nc = Math.min(15 - nr, Math.round((c / sum) * 15));
    freq[i * HANDS + k] = nr * 16 + nc;
    values[(i * 2 + 1) * HANDS + k] = code(Math.max(-3, evC));
    values[i * 2 * HANDS + k] = code(Math.max(-3, evR));
  }
});

// equity of every hand class against every other, from the solver's tables: the last block of tables.bin
const equity = JSON.parse(readFileSync(new URL('./equity.json', import.meta.url), 'utf8'));
const eq = [];
for (let a = 0; a < HANDS; a++) for (let b = 0; b < a; b++) eq.push(Math.round(equity[a * HANDS + b] * 255));
const b64 = (a) => Buffer.from(a).toString('base64');
const out = `/* Generated by tools/preflop-solver/pack.mjs; do not edit. Solved for this app: no rake, no ante, 100 big blinds.
   META: key, bet faced, pot, raise size, whether folding is an option. FREQ: per key and hand, sixteenths of raise and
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
