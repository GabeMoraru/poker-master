// How far two solver runs differ, from the most met situations to the rarest: to check that a change to the solver
// leaves its answers alone. Two runs that differ only in their seed show how much of that is noise.
//   node tools/preflop-solver/compare.mjs <a.jsonl> <b.jsonl>
import {readFileSync} from 'node:fs';
import process from 'node:process';

const read = (file) =>
  new Map(
    readFileSync(file, 'utf8')
      .trimEnd()
      .split('\n')
      .map((line) => JSON.parse(line))
      .map((node) => [node.h, node]),
  );
const [a, b] = process.argv.slice(2).map(read);
const share = (hand) => {
  const [row, column] = [Math.floor(hand / 13), hand % 13];
  return (row === column ? 6 : column > row ? 4 : 12) / 1326;
};
const met = (node) => node.w.reduce((sum, w) => sum + w, 0);
const shared = [...a.values()].filter((node) => b.has(node.h)).sort((x, y) => met(y) - met(x));
if (shared.length < Math.max(a.size, b.size)) console.log(`only ${shared.length} of ${a.size} and ${b.size} in both`);
for (const [from, to] of [
  [0, 20],
  [20, 200],
  [200, 1000],
  [1000, 3000],
]) {
  const nodes = shared.slice(from, to);
  if (!nodes.length) break;
  let [play, range] = [0, 0];
  for (const x of nodes) {
    const y = b.get(x.h);
    const n = x.to.length;
    const total = Array(n).fill(0);
    x.s.forEach((s, i) => {
      const gap = share(Math.floor(i / n)) * (s - y.s[i]);
      play += Math.abs(gap) / 2;
      total[i % n] += gap;
    });
    range += Math.max(...total.map(Math.abs));
  }
  const percent = (x) => `${((100 * x) / nodes.length).toFixed(2)}%`;
  console.log(
    `situations ${from + 1}-${from + nodes.length}: hands played differently ${percent(play)}, whole range ${percent(range)}`,
  );
}
