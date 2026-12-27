/* eslint-disable @typescript-eslint/no-unused-expressions -- prettier turns this file's short loop bodies into sequences */
// Measures how much of the pot a hand really wins from the turn on, by its equity on the flop, its position and the
// money behind: solves turns after sampled flops and prints the table src/model/realize.ts holds.
// node tools/calibrate-realization.mjs <part>/<parts> > part.json, then ... merge part*.json
import {readFileSync} from 'node:fs';
import {Solver} from '../src/model/solver.ts';
import {idOf} from '../src/model/cards.ts';
import {evaluate} from '../src/model/evaluate.ts';
import {makeRandom} from '../src/model/random.ts';

const KNOTS = 11;
const BEHIND = [0.4, 1.2, 3.5, 12];
if (process.argv[2] === 'merge') {
  const rows = process.argv.slice(3).flatMap((f) => JSON.parse(readFileSync(f, 'utf8')));
  // least squares for a piecewise-linear curve per position and depth
  for (const position of [0, 1])
    for (const behind of BEHIND) {
      const mine = rows.filter((r) => r[0] === position && r[1] === behind);
      const SIZE = 2 * KNOTS;
      const A = Array.from({length: SIZE}, () => new Float64Array(SIZE + 1));
      for (const [, , e, y, w, swing] of mine) {
        const at = Math.min(KNOTS - 2, Math.floor(e * (KNOTS - 1)));
        const f = e * (KNOTS - 1) - at;
        const x = [
          [at, (1 - f) * (1 - swing)],
          [at + 1, f * (1 - swing)],
          [KNOTS + at, (1 - f) * swing],
          [KNOTS + at + 1, f * swing],
        ];
        for (const [i, a] of x) {
          for (const [j, b] of x) A[i][j] += w * a * b;
          A[i][SIZE] += w * a * y;
        }
      }
      // a light pull toward plain equity, and toward a smooth curve, where there is little data
      const mass = mine.reduce((s, r) => s + r[4], 0);
      for (let i = 0; i < SIZE; i++)
        ((A[i][i] += mass * 1e-4), (A[i][SIZE] += (mass * 1e-4 * (i % KNOTS)) / (KNOTS - 1)));
      for (const start of [0, KNOTS])
        for (let i = start + 1; i < start + KNOTS - 1; i++)
          for (const [j, a] of [
            [i - 1, 1],
            [i, -2],
            [i + 1, 1],
          ])
            for (const [k, b] of [
              [i - 1, 1],
              [i, -2],
              [i + 1, 1],
            ])
              A[j][k] += mass * 1e-3 * a * b;
      for (let i = 0; i < SIZE; i++)
        for (let r = 0; r < SIZE; r++) {
          if (r === i) continue;
          const k = A[r][i] / A[i][i];
          for (let c = i; c <= SIZE; c++) A[r][c] -= k * A[i][c];
        }
      const fit = Array.from(A, (row, i) => row[SIZE] / row[i]);
      // more equity is never worth less: where data is thin (hopeless hands, strong draws) the fit wanders
      for (const o of [0, KNOTS]) for (let i = o + KNOTS - 2; i >= o; i--) fit[i] = Math.min(fit[i], fit[i + 1]);
      const at = (e, o) => {
        const i = Math.min(KNOTS - 2, Math.floor(e * (KNOTS - 1)));
        const f = e * (KNOTS - 1) - i;
        return fit[o + i] * (1 - f) + fit[o + i + 1] * f;
      };
      let error = 0,
        plain = 0;
      for (const [, , e, y, w, swing] of mine)
        ((error += w * (y - (1 - swing) * at(e, 0) - swing * at(e, KNOTS)) ** 2), (plain += w * (y - e) ** 2));
      console.log(
        `  // ${position ? 'in' : 'out of'} position, ${behind} pots behind (error ${Math.sqrt(error / mass).toFixed(3)}, plain equity ${Math.sqrt(plain / mass).toFixed(3)})`,
      );
      for (const o of [0, KNOTS])
        console.log(
          `  [${fit
            .slice(o, o + KNOTS)
            .map((v) => v.toFixed(3))
            .join(', ')}],`,
        );
    }
  process.exit();
}

const [part, parts] = process.argv[2].split('/').map(Number);
const FLOPS = [
  'KS 8D 3C',
  'AS 7S 2D',
  'JH TH 6C',
  '9S 8D 5C',
  'QD QS 4H',
  'TS 5H 2H',
  'AC KD 9D',
  '7H 6H 5S',
  '6S 3D 3C',
  'KH JD 4S',
  'AD 5C 4C',
  'QS 7D 6D',
];
const opener = (h, l, s) =>
  h === l || h === 12 ? 1 : s ? (h >= 9 || (h - l <= 3 && h > 3) ? 1 : 0) : h >= 8 && l >= 6 ? 1 : 0;
const caller = (h, l, s) =>
  h === l
    ? h < 9
      ? 1
      : 0
    : s
      ? h >= 9 || h - l <= 3
        ? 1
        : 0
      : h === 12
        ? l < 11 && l > 5
          ? 1
          : 0
        : h >= 8 && l >= 7
          ? 1
          : 0;
function range(f, board) {
  const cards = [],
    weights = [];
  for (let a = 0; a < 52; a++)
    for (let b = a + 1; b < 52; b++) {
      if (board.includes(a) || board.includes(b)) continue;
      const w = f(b >> 2, a >> 2, (a & 3) === (b & 3));
      if (w > 0) (cards.push(b, a), weights.push(w));
    }
  return {cards: Uint8Array.from(cards), weights: Float64Array.from(weights)};
}
const without = (r, card) => {
  const cards = [],
    weights = [];
  const most = Math.max(...r.weights);
  r.weights.forEach(
    (w, i) =>
      w > most * 0.03 &&
      r.cards[2 * i] !== card &&
      r.cards[2 * i + 1] !== card &&
      (cards.push(r.cards[2 * i], r.cards[2 * i + 1]), weights.push(w)),
  );
  return {cards: Uint8Array.from(cards), weights: Float64Array.from(weights)};
};
const random = makeRandom(part * 77 + 5);
const rows = [];
for (const [index, text] of FLOPS.entries()) {
  if (index % parts !== part) continue;
  const flop = text.split(' ').map(idOf);
  for (const line of [
    [
      {type: 'check', to: 0},
      {type: 'check', to: 0},
    ],
    [
      {type: 'check', to: 0},
      {type: 'raise', to: 8},
      {type: 'call', to: 8},
    ],
  ]) {
    const openerFirst = index % 2 === 0;
    const pair = openerFirst ? [range(opener, flop), range(caller, flop)] : [range(caller, flop), range(opener, flop)];
    const ranges = new Solver({
      board: flop,
      ranges: pair,
      pot: 11,
      stack: 195,
      history: line,
      minBet: 2,
      iterations: 60,
    }).rangesAfter();
    // equity on the flop of each hand against the other range, over a spread of runouts
    const equities = [0, 1].map((p) => {
      const mine = ranges[p],
        theirs = ranges[1 - p];
      const squares = new Float64Array(mine.weights.length),
        runs = new Float64Array(mine.weights.length),
        won = new Float64Array(mine.weights.length),
        met = new Float64Array(mine.weights.length);
      for (let k = 0; k < 120; k++) {
        const deck = [];
        while (deck.length < 2) {
          const c = Math.floor(random() * 52);
          if (!flop.includes(c) && !deck.includes(c)) deck.push(c);
        }
        const score = (r) =>
          Array.from(r.weights, (_, i) =>
            deck.includes(r.cards[2 * i]) || deck.includes(r.cards[2 * i + 1])
              ? -1
              : evaluate([r.cards[2 * i], r.cards[2 * i + 1], ...flop, ...deck]),
          );
        const [a, b] = [score(mine), score(theirs)];
        a.forEach((s, i) => {
          if (s < 0) return;
          let h = 0,
            m = 0;
          b.forEach((o, j) => {
            const w = theirs.weights[j];
            if (o < 0 || w < 0.03) return;
            m += w;
            h += w * (s > o ? 1 : s === o ? 0.5 : 0);
          });
          met[i] += m;
          won[i] += h;
          squares[i] += (h / m) ** 2;
          runs[i]++;
        });
      }
      return {
        e: won.map((w, i) => w / met[i]),
        swing: won.map((w, i) => {
          const e = w / met[i];
          return Math.max(0, Math.min(1, (squares[i] / runs[i] - e * e) / Math.max(0.02, e * (1 - e))));
        }),
      };
    });
    for (const behind of BEHIND) {
      const sums = [0, 1].map((p) => ({
        y: new Float64Array(ranges[p].weights.length),
        n: new Float64Array(ranges[p].weights.length),
      }));
      for (let k = 0; k < 5; k++) {
        let turn;
        do turn = Math.floor(random() * 52);
        while (flop.includes(turn));
        const pot = 40;
        const pairOnTurn = [without(ranges[0], turn), without(ranges[1], turn)];
        const solver = new Solver({
          board: [...flop, turn],
          ranges: pairOnTurn,
          pot,
          stack: Math.round(pot * behind),
          history: [],
          minBet: 2,
          iterations: 20,
        });
        for (const p of [0, 1]) {
          const values = solver.rootValues(p);
          ranges[p].weights.forEach((_, i) => {
            const c = solver.classOf(p, ranges[p].cards[2 * i], ranges[p].cards[2 * i + 1]);
            if (c >= 0) ((sums[p].y[i] += values[c] / pot), sums[p].n[i]++);
          });
        }
      }
      for (const p of [0, 1])
        ranges[p].weights.forEach(
          (w, i) =>
            sums[p].n[i] &&
            w > 0.03 &&
            rows.push([
              p,
              behind,
              +equities[p].e[i].toFixed(3),
              +(sums[p].y[i] / sums[p].n[i]).toFixed(3),
              +(w * sums[p].n[i]).toFixed(3),
              +equities[p].swing[i].toFixed(3),
            ]),
        );
    }
  }
}
console.log(JSON.stringify(rows));
