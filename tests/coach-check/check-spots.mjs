// Proves every `exact` and `derived` answer from the cards and the price. Run: node tests/coach-check/check-spots.mjs
import process from 'node:process';
import {SOURCES, SPOTS} from './spots.mjs';
import {replay} from './table.mjs';
import {cards, equity, score} from './equity.mjs';

const pct = (x) => `${(100 * x).toFixed(1)}%`;
let bad = 0;
const ids = new Set();
for (const s of SPOTS) {
  const fail = (why) => {
    bad++;
    console.log(`FAIL ${s.id}: ${why}`);
  };
  if (ids.has(s.id)) fail('duplicate id');
  ids.add(s.id);
  if (s.source && !SOURCES[s.source]) fail(`unknown source ${s.source}`);
  let t;
  try {
    t = replay(s);
  } catch (e) {
    fail(e.message);
    continue;
  }
  const known = new Set([...cards(s.cards), ...cards(s.board ?? '')]);
  if (known.size !== 2 + t.board.length) fail('duplicate card');
  const clash = s.good.concat(s.ok ?? []).filter((m) => s.bad.includes(m));
  if (clash.length) fail(`both right and wrong: ${clash}`);
  const legal = t.toCall > 0 ? ['fold', 'call', 'raise'] : ['fold', 'check', s.board ? 'bet' : 'raise'];
  for (const m of [...s.good, ...(s.ok ?? []), ...s.bad]) if (!legal.includes(m)) fail(`${m} isn't legal here`);

  let note = '';
  const every = () => {
    const d = [...Array(52).keys()].filter((c) => !known.has(c));
    return d.flatMap((a, i) => d.slice(i + 1).map((b) => [a, b]));
  };
  if (s.nuts) {
    const board = cards(s.board),
      mine = score([...cards(s.cards), ...board]);
    if (every().some((v) => score([...v, ...board]) >= mine)) fail('not the nuts');
    note = 'nuts';
  } else if (s.certainty === 'derived') {
    const e = equity(s.cards, s.range === 'any' ? every() : s.range, s.board);
    note = `equity ${pct(e)}, price ${pct(t.price)}`;
    if (s.good.includes('call') !== e > t.price) fail(`answer contradicts the numbers: ${note}`);
    if (Math.abs(e - t.price) < 0.04) fail(`too close to call derived: ${note}`);
  } else if (s.certainty === 'exact' && s.board && t.toCall > 0) {
    const all = every().map((v) => equity(s.cards, [v], s.board));
    const lo = Math.min(...all),
      hi = Math.max(...all);
    note = `equity ${pct(lo)} to ${pct(hi)} over all hands, price ${pct(t.price)}`;
    if (s.good.includes('call') ? lo <= t.price : hi >= t.price) fail(`not true against every hand: ${note}`);
  }
  console.log(
    `${s.id.padEnd(28)} ${s.certainty.padEnd(8)} pot ${t.pot.toFixed(1).padStart(6)} call ${t.toCall.toFixed(2).padStart(6)} ${note}`,
  );
}
console.log(`${SPOTS.length} situations, ${bad} problems`);
process.exitCode = bad ? 1 : 0;
