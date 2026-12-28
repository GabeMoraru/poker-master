import assert from 'node:assert/strict';
import {test} from 'node:test';
import {advisePreflop, handIndex, preflopRange} from '../src/preflop/index.ts';
import {combos} from '../src/preflop/equity.ts';
import {strategyFor} from '../src/preflop/strategy.ts';

const RANKS = 'AKQJT98765432';
const HAND = Array.from({length: 169}, (_, k) => {
  const [r, c] = [Math.floor(k / 13), k % 13];
  return r === c ? RANKS[r] + RANKS[r] : c > r ? `${RANKS[r]}${RANKS[c]}s` : `${RANKS[c]}${RANKS[r]}o`;
});
const full = (n) => Array(n).fill(100);
const folds = (n) => Array.from({length: n}, (_, seat) => ({seat, type: 'fold', to: 0}));
const spot = (players, hero, hand, actions) => ({players, hero, hand, stacks: full(players), actions});
const best = (s) => {
  const advice = advisePreflop(s);
  return advice.options[advice.best];
};
/** share of all hands, 0..1 */
const share = (weights) => weights.reduce((sum, w, k) => sum + w * combos(k), 0) / 1326;

test('hand classes map to the 13x13 grid and back', () => {
  HAND.forEach((hand, k) => assert.equal(handIndex(hand), k));
  assert.throws(() => handIndex('AK'));
  assert.throws(() => handIndex('77s'));
});

test('the first raise widens seat by seat, and a 6-seat table is a 9-seat table after three folds', () => {
  const widths = Array.from({length: 7}, (_, seat) => share(strategyFor(9, seat, full(9), folds(seat)).raise));
  for (let i = 1; i < 7; i++) assert.ok(widths[i] > widths[i - 1], `seat ${i}: ${widths}`);
  assert.ok(widths[0] > 0.06 && widths[0] < 0.14, `first of nine opens ${widths[0]}`);
  assert.ok(widths[6] > 0.28 && widths[6] < 0.4, `button opens ${widths[6]}`);
  // GTO Wizard's live solution opens 19.5% from the cutoff to 5 big blinds (blog, Introducing Multiway Preflop Solving)
  assert.ok(Math.abs(widths[5] - 0.195) < 0.03, `cutoff opens ${widths[5]}`);
  assert.deepEqual(strategyFor(6, 0, full(6), []).raise, strategyFor(9, 3, full(9), folds(3)).raise);
  assert.ok(share(strategyFor(2, 0, full(2), []).raise) > 0.75);
});

test('the big blind defends more hands against later seats and smaller raises', () => {
  const defends = (opener, to) =>
    1 -
    share(
      strategyFor(6, 5, full(6), [
        ...folds(opener),
        {seat: opener, type: 'raise', to},
        ...[1, 2, 3, 4].filter((s) => s > opener).map((seat) => ({seat, type: 'fold', to: 0})),
      ]).fold,
    );
  const bySeat = [0, 1, 2, 3].map((opener) => defends(opener, 2.5));
  for (let i = 1; i < 4; i++) assert.ok(bySeat[i] > bySeat[i - 1], `${bySeat}`);
  const bySize = [2, 2.5, 3, 4, 6, 10].map((to) => defends(3, to));
  for (let i = 1; i < 6; i++) assert.ok(bySize[i] < bySize[i - 1], `${bySize}`);
});

test('aces and kings never fold, and aces raise unless trapping a re-raise', () => {
  const lines = [
    [],
    [{seat: 0, type: 'raise', to: 2.5}],
    [{seat: 0, type: 'call', to: 1}],
    [
      {seat: 0, type: 'raise', to: 2.5},
      {seat: 1, type: 'raise', to: 7.5},
    ],
    [{seat: 0, type: 'raise', to: 100}],
  ];
  for (const actions of lines) {
    const hero = actions.length;
    for (const hand of ['AA', 'KK']) assert.notEqual(best(spot(6, hero, hand, actions)).type, 'fold');
    if (actions.length < 2 && actions[0]?.to !== 100) assert.equal(best(spot(6, hero, 'AA', actions)).type, 'raise');
  }
});

test('short stacks go all in or fold, as widely as the known heads-up balance and tighter from earlier seats', () => {
  const short = (n, blinds) => Array(n).fill(blinds);
  // two players with 10 big blinds each: about 58% goes all in and 37% calls
  const goes = share(strategyFor(2, 0, short(2, 10), []).raise);
  const calls = share(strategyFor(2, 1, short(2, 10), [{seat: 0, type: 'raise', to: 10}]).passive);
  assert.ok(Math.abs(goes - 0.58) < 0.02 && Math.abs(calls - 0.37) < 0.02, `${goes} and ${calls}`);
  const widths = Array.from({length: 8}, (_, seat) => share(strategyFor(9, seat, short(9, 8), folds(seat)).raise));
  for (let i = 1; i < 8; i++) assert.ok(widths[i] > widths[i - 1] - 0.005, `seat ${i}: ${widths}`);
  for (const [seat, hand, type] of [
    [0, 'K9o', 'fold'],
    [3, 'K9s', 'raise'],
    [4, 'Q8s', 'raise'],
    [4, '72o', 'fold'],
  ]) {
    const move = best({players: 6, hero: seat, hand, stacks: short(6, 8), actions: folds(seat)});
    assert.equal(move.type, type, `${hand} from seat ${seat}`);
    assert.equal(move.allIn, type === 'raise');
  }
});

test('any stack from $30 to $240 is close to a solved one', () => {
  for (const stack of [15, 18, 20, 24, 28, 33, 40, 47, 50, 53, 63, 75, 84, 100, 119])
    for (const [players, seat, actions] of [
      [2, 0, []],
      [6, 3, folds(3)],
      [6, 5, [...folds(3), {seat: 3, type: 'raise', to: 5}, {seat: 4, type: 'fold', to: 0}]],
      [6, 3, [{seat: 0, type: 'call', to: 1}, ...folds(3).slice(1)]],
    ]) {
      const {source, raiseTo} = strategyFor(players, seat, Array(players).fill(stack), actions);
      assert.notEqual(source, 'estimated', `${stack} big blinds, ${players} players, seat ${seat}`);
      assert.ok(raiseTo > 1 && raiseTo <= stack);
    }
});

test('good suited hands and pairs call a raise that several players have called', () => {
  const crowd = [{seat: 0, type: 'raise', to: 2.5}, ...[1, 2, 3, 4].map((seat) => ({seat, type: 'call', to: 2.5}))];
  for (const hand of ['KQs', 'JTs', '88', '22']) assert.notEqual(best(spot(6, 5, hand, crowd)).type, 'fold', hand);
  assert.equal(best(spot(6, 5, '72o', crowd)).type, 'fold');
});

test('the chance to win counts everyone in the pot', () => {
  const crowd = (n) => [
    {seat: 0, type: 'raise', to: 2.5},
    ...folds(5)
      .slice(1)
      .map((f) => (f.seat < n ? {...f, type: 'call', to: 2.5} : f)),
  ];
  const chances = [1, 2, 3, 4].map((n) => advisePreflop(spot(6, 5, 'ATo', crowd(n))));
  chances.forEach(({equity, rivals}, i) => {
    assert.equal(rivals, i + 1);
    if (i) assert.ok(equity < chances[i - 1].equity - 0.02, `${equity}`);
  });
  assert.match(chances[2].details.join(' '), /beat all 3 opponents about 2\d% of the time/);
});

test('trash folds to an all-in, and any two cards check for free', () => {
  assert.equal(best(spot(6, 1, '72o', [{seat: 0, type: 'raise', to: 100}])).type, 'fold');
  const limped = [...folds(4), {seat: 4, type: 'call', to: 1}];
  const advice = advisePreflop(spot(6, 5, '72o', limped));
  assert.ok(advice.options.every((option) => option.type !== 'fold'));
});

/** plays a random legal line and checks every decision on the way */
function randomLine(random, players) {
  const actions = [];
  const bets = full(players).fill(0);
  bets[players - 2] = 0.5;
  bets[players - 1] = 1;
  const live = bets.map(() => true);
  const acted = bets.map(() => false);
  let [bet, step, seat] = [1, 1, 0];
  for (let guard = 0; guard < 40; guard++) {
    const open = live[seat] && bets[seat] < 100 && (!acted[seat] || bets[seat] < bet);
    if (live.filter(Boolean).length < 2) return;
    if (open) {
      const s = {...spot(players, seat, HAND[Math.floor(random() * 169)], [...actions])};
      const advice = advisePreflop(s);
      const where = JSON.stringify(s);
      const total = advice.options.reduce((sum, option) => sum + option.freq, 0);
      assert.ok(Math.abs(total - 1) < 1e-4, `frequencies add to ${total}: ${where}`);
      assert.ok(
        advice.options.some((option) => option.type === (bets[seat] >= bet ? 'check' : 'call')),
        where,
      );
      for (const option of advice.options) {
        assert.ok(Number.isFinite(option.ev) && option.freq >= 0, where);
        assert.equal(option.to * 2, Math.round(option.to * 2), `${option.to} is off the chip grid: ${where}`);
        if (option.type === 'raise')
          assert.ok(
            option.to === 100 || (option.to >= bet + step && option.to < 100),
            `raise to ${option.to}: ${where}`,
          );
      }
      assert.ok(
        advice.options[advice.best].ev >= Math.max(...advice.options.map((option) => option.ev)) - 1e-6 ||
          advice.options[advice.best].freq > 0.3,
        where,
      );
      for (const text of [advice.label, advice.reason, ...advice.details]) {
        assert.ok(text.length <= 90, `${text.length} characters: ${text}`);
        assert.ok(!/undefined|NaN/.test(text), text);
      }
      for (let other = 0; other < players; other++) {
        const range = preflopRange(s, other);
        assert.ok(range.length === 169 && Math.max(...range) > 0.99 && range.every((x) => x >= 0 && x <= 1), where);
      }
      const roll = random();
      acted[seat] = true;
      if (roll < 0.35 && bets[seat] < bet) {
        live[seat] = false;
        actions.push({seat, type: 'fold', to: bets[seat]});
      } else if (roll < 0.75 || bet >= 100) {
        actions.push({seat, type: bets[seat] < bet ? 'call' : 'check', to: bet});
        bets[seat] = bet;
      } else {
        const to = random() < 0.1 ? 100 : Math.min(100, bet + step + Math.floor(random() * 4 * bet) / 2);
        step = Math.max(step, to - bet);
        bet = to;
        bets[seat] = to;
        actions.push({seat, type: 'raise', to});
      }
    }
    seat = (seat + 1) % players;
  }
}

test('every legal line, however odd, gets legal sizes, sane numbers and a usable range', () => {
  let state = 7;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 150; i++) randomLine(random, [2, 6, 9][i % 3]);
});
