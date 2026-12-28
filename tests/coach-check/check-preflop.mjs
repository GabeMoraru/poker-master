// Looks for preflop play that can't be right in the spots that come up most, for 2, 6 and 9 players.
// Run: node tests/coach-check/check-preflop.mjs
import process from 'node:process';
import {advisePreflop} from '../../src/preflop/index.ts';
import {combos} from '../../src/preflop/equity.ts';
import {strategyFor} from '../../src/preflop/strategy.ts';

const RANKS = 'AKQJT98765432';
const at = (high, low, suited) => (suited ? high * 13 + low : low * 13 + high);
const nameOf = (k) => {
  const [row, col] = [Math.floor(k / 13), k % 13];
  return row === col
    ? RANKS[row].repeat(2)
    : RANKS[Math.min(row, col)] + RANKS[Math.max(row, col)] + (col > row ? 's' : 'o');
};
const raise = (seat, to) => ({seat, type: 'raise', to});
const fold = (seat) => ({seat, type: 'fold', to: 0});
const call = (seat, to) => ({seat, type: 'call', to});
const folds = (from, to) => Array.from({length: to - from}, (_, i) => fold(from + i));
const deep = (players) => Array(players).fill(100);

// name: [players, hero, actions, hands that must never be folded outright]
const LINES = {
  // The opening raise is 5 big blinds, as in live games. Hands that three separate solutions open every time are listed;
  // TT and AQo from the first of nine, and 22 and 76s on the button, are worth within 0.02 of folding, so either is right.
  '6 players, first in under the gun': [6, 0, [], 'AA KK QQ JJ TT 99 AKs AKo AQs AQo AJs KQs'],
  '6 players, first in on the button': [6, 3, folds(0, 3), '66 A5s A2s ATo A9o KQo KTo QTs T9s'],
  '9 players, first in under the gun': [9, 0, [], 'AA KK QQ JJ AKs AKo AQs'],
  'big blind against a button raise to 5': [6, 5, [...folds(0, 3), raise(3, 5), fold(4)], '99 AJs KQs AQo'],
  'button against a cutoff raise to 5': [6, 3, [...folds(0, 2), raise(2, 5)], 'JJ AQs AKo'],
  '9 players, big blind against a first-seat raise to 5': [9, 8, [raise(0, 5), ...folds(1, 8)], 'QQ JJ AKs AKo'],
  'button raised to 22 by the big blind': [6, 3, [...folds(0, 3), raise(3, 5), fold(4), raise(5, 22)], 'KK QQ AKs AKo'],
  'big blind, a raise to 5 and two callers': [
    6,
    5,
    [fold(0), raise(1, 5), call(2, 5), call(3, 5), fold(4)],
    'QQ 99 88 AQo KQs AJs',
  ],
  'big blind against a button raise': [6, 5, [...folds(0, 3), raise(3, 2.5), fold(4)], '22 A2s ATo KTs T9s 76s'],
  'big blind against a first-seat raise': [6, 5, [raise(0, 2.5), ...folds(1, 5)], '66 AJs KQs AQo'],
  'button against a cutoff raise': [6, 3, [...folds(0, 2), raise(2, 2.5)], '99 AJs KQs AQo'],
  'small blind against a button raise': [6, 4, [...folds(0, 3), raise(3, 2.5)], '99 AJs KQs AQo'],
  '9 players, button against a first-seat raise': [9, 6, [raise(0, 2.5), ...folds(1, 6)], 'QQ JJ AKs AKo AQs'],
  '9 players, big blind against a first-seat raise': [9, 8, [raise(0, 2.5), ...folds(1, 8)], 'QQ JJ TT AKs AKo AQs'],
  'button raised by the big blind': [
    6,
    3,
    [...folds(0, 3), raise(3, 2.5), fold(4), raise(5, 11)],
    'QQ JJ TT AKs AKo AQs KQs',
  ],
  'cutoff raised by the button': [
    6,
    2,
    [...folds(0, 2), raise(2, 2.5), raise(3, 7.5), fold(4), fold(5)],
    'QQ JJ AKs AKo AQs',
  ],
  'first seat raised by the big blind': [6, 0, [raise(0, 2.5), ...folds(1, 5), raise(5, 11)], 'KK QQ JJ AKs AKo'],
  '9 players, first seat raised by the big blind': [
    9,
    0,
    [raise(0, 2.5), ...folds(1, 8), raise(8, 11)],
    'KK QQ JJ AKs',
  ],
  'big blind facing a button 4-bet': [
    6,
    5,
    [...folds(0, 3), raise(3, 2.5), fold(4), raise(5, 11), raise(3, 24)],
    'KK QQ AKs AKo',
  ],
  'button facing a cutoff 4-bet': [
    6,
    3,
    [...folds(0, 2), raise(2, 2.5), raise(3, 7.5), fold(4), fold(5), raise(2, 21)],
    'KK QQ AKs AKo',
  ],
  'big blind, a raise and one caller': [
    6,
    5,
    [fold(0), fold(1), raise(2, 2.5), call(3, 2.5), fold(4)],
    'QQ TT 88 22 AQo KQs AJs',
  ],
  'button, a raise and one caller': [6, 3, [raise(0, 2.5), fold(1), call(2, 2.5)], 'KK QQ JJ AKs AKo AQs'],
  'big blind, a raise and two callers': [
    6,
    5,
    [fold(0), raise(1, 2.5), call(2, 2.5), call(3, 2.5), fold(4)],
    'QQ 99 88 55 22 AQo KQo KJs AJs',
  ],
  'heads-up, big blind against a raise': [2, 1, [raise(0, 2.5)], '22 A2o K5s QTo 76s'],
  'heads-up, button re-raised': [2, 0, [raise(0, 2.5), raise(1, 11)], 'QQ 99 AQo ATs KQs'],
  'button over one limper': [6, 3, [call(0, 1), fold(1), fold(2)], 'QQ AKo 66 KQs'],
};
const TOLERANCE = 0.25;
let bad = 0;
const report = (text) => {
  bad++;
  console.log(`  ${text}`);
};

for (const [line, [players, hero, actions, keep]] of Object.entries(LINES)) {
  const play = strategyFor(players, hero, deep(players), actions);
  const plays = (k) => 1 - play.fold[k];
  let sum = 0;
  for (let k = 0; k < 169; k++) sum += plays(k) * combos(k);
  console.log(`${line}: plays ${((100 * sum) / 1326).toFixed(1)}% (${play.source})`);
  for (const hand of keep.split(' ')) {
    const k = [...Array(169).keys()].find((i) => nameOf(i) === hand);
    if (plays(k) < 0.5) report(`folds ${hand} ${Math.round(100 * play.fold[k])}% of the time`);
  }
  // A better hand of the same kind should not be folded while the worse one plays.
  const worse = [];
  for (let i = 0; i < 13; i++)
    for (let j = i + 1; j < 13; j++) {
      if (plays(j * 14) - plays(i * 14) > TOLERANCE) worse.push(`${nameOf(j * 14)} over ${nameOf(i * 14)}`);
      if (plays(at(i, j, false)) - plays(at(i, j, true)) > TOLERANCE)
        worse.push(`${nameOf(at(i, j, false))} over ${nameOf(at(i, j, true))}`);
    }
  if (worse.length)
    report(
      `plays the worse hand: ${worse.slice(0, 8).join(', ')}${worse.length > 8 ? ` and ${worse.length - 8} more` : ''}`,
    );
  // Nobody should be told to put in 100 big blinds before there is a re-raise.
  if (actions.filter((a) => a.type === 'raise').length < 2)
    for (const hand of ['AA', '66', 'K9o']) {
      const advice = advisePreflop({players, hero, hand, stacks: deep(players), actions});
      const best = advice.options[advice.best];
      if (best.type === 'raise' && best.to > Math.max(25, 7 * (actions.findLast((a) => a.type === 'raise')?.to ?? 0)))
        report(`raises ${hand} to ${best.to} big blinds`);
    }
}

// The same with the shorter stacks: what must be played whatever the stack, and that nothing is told apart the wrong way.
const SHORT_LINES = {
  'button, first in': [6, 3, folds(0, 3), '66 A8s ATo KJs KQo'],
  '9 players, first seat': [9, 0, [], 'AA KK QQ JJ AKs AKo AQs'],
  'heads-up, button': [2, 0, [], '22 A2o K7o Q9o T8s'],
  'big blind against a button raise to 5': [6, 5, [...folds(0, 3), raise(3, 5), fold(4)], '99 AJs AQo KQs'],
  'big blind against a button raise to 2.5': [6, 5, [...folds(0, 3), raise(3, 2.5), fold(4)], '66 ATs AJo KQo'],
  'button over one limper': [6, 3, [call(0, 1), fold(1), fold(2)], 'QQ 99 AKo AJs'],
  'heads-up, big blind against a raise': [2, 1, [raise(0, 2.5)], '44 A8o KTs QJs'],
};
for (const stack of [12.5, 15, 18, 20, 24, 28, 33, 40, 47, 55, 63, 75])
  for (const [line, [players, hero, actions, keep]] of Object.entries(SHORT_LINES)) {
    const play = strategyFor(players, hero, Array(players).fill(stack), actions);
    for (const hand of keep.split(' ')) {
      const k = [...Array(169).keys()].find((i) => nameOf(i) === hand);
      if (play.fold[k] > 0.5) report(`${stack} big blinds, ${line}: folds ${hand}`);
    }
    for (let i = 0; i < 12; i++)
      if (play.fold[i * 14] > play.fold[(i + 1) * 14] + TOLERANCE)
        report(`${stack} big blinds, ${line}: folds ${nameOf(i * 14)} but not ${nameOf((i + 1) * 14)}`);
  }

console.log('raising first with each pair: a bigger pair is never worth less');
for (const players of [6, 9])
  for (let hero = 0; hero < players - 2; hero++) {
    const worth = [...RANKS].map((rank) => {
      const spot = {players, hero, hand: rank + rank, stacks: deep(players), actions: folds(0, hero)};
      return advisePreflop(spot).options.find((option) => option.type === 'raise').ev;
    });
    // values are stored in steps of up to 0.05 near zero, and two runs of the solver differ by about 0.03
    const wrong = worth.flatMap((ev, i) => {
      const best = Math.max(...worth.slice(i + 1));
      return best > ev + 0.08 ? [`${RANKS[i].repeat(2)} ${ev.toFixed(2)}, a smaller pair ${best.toFixed(2)}`] : [];
    });
    if (wrong.length) report(`${players} players, seat ${hero}: ${wrong.join('; ')}`);
  }

console.log('big blind against bigger and bigger button raises');
let before = null;
for (const to of [2, 2.5, 3, 3.5, 4, 5, 6, 8]) {
  const play = strategyFor(6, 5, deep(6), [...folds(0, 3), raise(3, to), fold(4)]);
  let sum = 0;
  for (let k = 0; k < 169; k++) sum += (1 - play.fold[k]) * combos(k);
  if (before !== null && sum > before + 13) report(`plays more hands against ${to} than against a smaller raise`);
  before = sum;
}
console.log(`${bad} problems`);
process.exitCode = bad ? 1 : 0;
