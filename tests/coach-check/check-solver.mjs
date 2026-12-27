// Checks the app's solver against games with known answers, and its river solutions against a plain card-by-card
// calculation. Run: node tests/coach-check/check-solver.mjs
import process from 'node:process';
import {cards, range, score} from './equity.mjs';
import {Solver} from '../../src/model/solver.ts';

let bad = 0;
const check = (name, got, want, by) => {
  const ok = Math.abs(got - want) <= by;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${got.toFixed(3)}, should be ${want.toFixed(3)}`);
};
const toRange = (text, board) => {
  const dead = cards(board);
  const hands = range(text).filter((h) => !h.some((c) => dead.includes(c)));
  return {cards: Uint8Array.from(hands.flat()), weights: new Float64Array(hands.length).fill(1)};
};
const handsOf = (r) => Array.from(r.weights, (_, i) => [r.cards[2 * i], r.cards[2 * i + 1]]);

// ---- Nuts or air against a bluff-catcher, bet B into P: bluffs are B / (P + 2B) of the bets, calls are P / (P + B).
{
  const board = '2c2d7h8sKc';
  const nutsAndAir = 'KhKs,KdKh,KdKs,5c4c,5d4d,5h4h,5s4s,6c4c,6d4d,6h4h,6s4s'; // 3 nuts, 8 air
  for (const [pot, stack] of [
    [100, 100],
    [100, 50],
    [100, 200],
  ]) {
    // The only bet is all in, so the size is fixed.
    const spec = {
      board: cards(board),
      ranges: [toRange('AcAd,AcAh,AcAs,AdAh,AdAs,AhAs', board), toRange(nutsAndAir, board)],
      pot,
      stack,
      minBet: stack,
      iterations: 2000,
    };
    const bettor = new Solver({...spec, history: [{type: 'check', to: 0}]}).decide();
    const size = bettor.strategy.length / bettor.actions.length;
    const solver = new Solver({
      ...spec,
      history: [
        {type: 'check', to: 0},
        {type: 'raise', to: stack},
      ],
    });
    const caller = solver.decide();
    const jam = bettor.actions.findIndex((a) => a.type === 'raise');
    if (bettor.actions.length !== 2) {
      bad++;
      console.log('FAIL expected check or all in only');
    }
    // Weight of each hand in the betting range, straight from the caller's side of the solve.
    const villains = handsOf(spec.ranges[1]);
    const isAir = (h) => h[0] >> 2 !== h[1] >> 2;
    const w = caller.opponentWeights;
    const air = villains.reduce((x, h, i) => x + (isAir(h) ? w[i] : 0), 0);
    const all = w.reduce((x, y) => x + y, 0);
    check(`bet ${stack} into ${pot}, bluffs among the bets`, air / all, stack / (pot + 2 * stack), 0.02);
    const n = caller.strategy.length / caller.actions.length;
    const call = caller.actions.findIndex((a) => a.type === 'call');
    const mean = Array.from({length: n}, (_, i) => caller.strategy[call * n + i]).reduce((x, y) => x + y, 0) / n;
    check(`bet ${stack} into ${pot}, how often the bluff-catcher calls`, mean, pot / (pot + stack), 0.03);
    if (jam < 0 || !size) bad++;
  }
}

// ---- Real ranges on the river: recompute what the best replies would win, one pair of hands at a time.
const BTN = '22+,A2s+,K5s+,Q8s+,J8s+,T8s,97s+,87s,76s,65s,A7o+,KTo+,QTo+,JTo';
const BB =
  '22,33,44,55,66,77,88,99,A2s+,K7s+,Q8s+,J8s+,T8s,97s,98s,86s,87s,76s,65s,54s,A9o,ATo,AJo,KTo,KJo,QTo,QJo,JTo';
for (const board of ['Ks8d4c2h7s', 'Kh9h4h2c7s', 'QsJd9c4h2s', '7c7d2sKhKd']) {
  const spec = {
    board: cards(board),
    ranges: [toRange(BB, board), toRange(BTN, board)],
    pot: 22,
    stack: 178,
    history: [],
    minBet: 2,
  };
  const solver = new Solver(spec);
  const hands = spec.ranges.map(handsOf);
  const strength = hands.map((hs) => hs.map((h) => score([...h, ...spec.board])));
  const share = (a, b) => a.some((c) => b.includes(c));
  const met = hands[0].map((h) => hands[1].map((v) => !share(h, v)));
  const chance = (node, a, player, i) => {
    const n = node.actions.length,
      size = node.strategySum.length / n,
      c = solver.classes[player].of[i];
    let sum = 0;
    for (let k = 0; k < n; k++) sum += node.strategySum[k * size + c];
    return sum > 0 ? node.strategySum[a * size + c] / sum : 1 / n;
  };
  // Value of each of the player's hands, playing its average strategy or (best) its best reply.
  const walk = (node, player, reach, best) => {
    const mine = hands[player];
    if (node.kind !== 'decision') {
      return mine.map((_, i) => {
        let v = 0;
        hands[1 - player].forEach((_, j) => {
          if (!reach[j] || !(player ? met[j][i] : met[i][j])) return;
          const [a, b] = [strength[player][i], strength[1 - player][j]];
          const result = node.kind === 'fold' ? (node.folder === player ? 0 : 1) : a > b ? 1 : a === b ? 0.5 : 0;
          v += reach[j] * (result * (spec.pot + node.put[0] + node.put[1]) - node.put[player]);
        });
        return v;
      });
    }
    if (node.player === player) {
      const kids = node.children.map((c) => walk(c, player, reach, best));
      return mine.map((_, i) =>
        best ? Math.max(...kids.map((k) => k[i])) : kids.reduce((x, k, a) => x + k[i] * chance(node, a, player, i), 0),
      );
    }
    const kids = node.children.map((c, a) =>
      walk(
        c,
        player,
        reach.map((r, j) => r * chance(node, a, 1 - player, j)),
        best,
      ),
    );
    return mine.map((_, i) => kids.reduce((x, k) => x + k[i], 0));
  };
  let gain = 0,
    pairs = 0;
  for (const row of met) for (const m of row) if (m) pairs++;
  const values = [0, 1].map((p) => {
    const reach = [...spec.ranges[1 - p].weights];
    const sum = (v) => v.reduce((x, y) => x + y, 0) / pairs;
    const own = sum(walk(solver.root, p, reach, false));
    gain += sum(walk(solver.root, p, reach, true)) - own;
    return own;
  });
  check(`${board}, both players' winnings add up to the pot`, values[0] + values[1], spec.pot, 0.01);
  check(`${board}, best replies gain, as a share of the pot`, gain / 2 / spec.pot, 0, 0.01);
  check(`${board}, the solver's own figure for that`, solver.exploitability(), gain / 2 / spec.pot, 0.002);
}

// ---- A flop is solved on a sample of turn and river cards. Draws must come in as often as they really do.
for (const [board, draws, straights] of [
  ['KhJh8c', 'Ah4h,Ah2h,Th7h,9h4h,7h5h,5h4h,Qh3h', 'QsTd,Tc9d,Ts9s'],
  ['Kh8h3c', 'AhTh,Ah2h,QhTh,9h4h,7h5h,5h4h,Jh6h', '7s6s,7c6d'],
  ['Td8d7s', 'AdKd,Ad2d,QdJd,5d4d,Kd3d', 'KhJh,6h5h,Jc9c'],
]) {
  const theirs = toRange('77+,AK,AQ,KQ,KJ,QJ,JT,T9s,98s,87s,A8s,A7s', board);
  const flop = cards(board);
  const rest = Array.from({length: 52}, (_, c) => c).filter((c) => !flop.includes(c));
  for (const [kind, text, by] of [
    ['flush draws', draws, 0.015],
    ['straight draws', straights, 0.015],
  ]) {
    const mine = toRange(text, board);
    const solver = new Solver({board: flop, ranges: [mine, theirs], pot: 20, stack: 100, history: [], minBet: 2});
    let [sampled, exact, met, pairs] = [0, 0, 0, 0];
    // the solver's figure for two hands already counts how many of their alikes can meet
    handsOf(mine).forEach((h, i) =>
      handsOf(theirs).forEach((o, j) => {
        sampled += solver.equity[solver.classes[0].of[i] * solver.sizes[1] + solver.classes[1].of[j]];
        if (!h.some((c) => o.includes(c))) pairs++;
      }),
    );
    for (const a of rest)
      for (const b of rest) {
        if (a >= b) continue;
        const live = (h) => !h.includes(a) && !h.includes(b);
        const others = handsOf(theirs)
          .filter(live)
          .map((h) => [h, score([...h, ...flop, a, b])]);
        for (const h of handsOf(mine).filter(live)) {
          const own = score([...h, ...flop, a, b]);
          for (const [o, their] of others) {
            if (h.some((c) => o.includes(c))) continue;
            exact += own > their ? 1 : own === their ? 0.5 : 0;
            met++;
          }
        }
      }
    check(`${board}, ${kind}: average win chance`, sampled / pairs, exact / met, by);
  }
}
console.log(`${bad} problems`);
process.exitCode = bad ? 1 : 0;
