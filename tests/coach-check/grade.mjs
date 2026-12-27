// Asks the coach about every situation and marks its answer. Run: node tests/coach-check/grade.mjs [--show] [id part]
import process from 'node:process';
import {SPOTS} from './spots.mjs';
import {replay} from './table.mjs';
import {onEveryCore} from './cores.mjs';
import {equity} from './equity.mjs';
import {replayHand} from '../../src/model/replay.ts';
import {viewFor} from '../../src/model/view.ts';
import {advise} from '../../src/model/coach.ts';
import {toneSegments} from '../../src/model/advice.ts';

const args = process.argv.slice(2);
const show = args.includes('--show');
const only = args.find((a) => !a.startsWith('--')) ?? '';
const DOLLARS = 2; // one big blind
const near = (a, b, by) => Math.abs(a - b) <= by;

const toState = (spot, table, relabel = (s) => s) => {
  const list = (text) => (text?.match(/../g) ?? []).map((c) => c[0] + relabel(c[1]).toUpperCase());
  const seat = (name) => table.seats.indexOf(name);
  return replayHand({
    players: spot.players,
    button: seat('BTN'),
    hero: seat(spot.hero),
    hole: list(spot.cards),
    board: list(spot.board),
    stacks: table.seats.map((s) => table.start[s] * DOLLARS),
    actions: table.history.map((h) =>
      h.move === 'bet' || h.move === 'raise' ? {type: 'raise', to: h.to * DOLLARS} : {type: h.move},
    ),
  });
};
const describe = (a) => (a.type === 'raise' ? `raise to $${a.to}` : a.type);

/** asks about one situation: the lines to print, and what to count */
function grade(spot) {
  const lines = [];
  const table = replay(spot);
  const problems = [];
  const notes = [];
  const state = toState(spot, table);
  const view = viewFor(state, table.seats.indexOf(spot.hero));
  const pot = state.seats.reduce((x, s) => x + s.total, 0);
  if (!near(pot, table.pot * DOLLARS, 1e-6) || !near(view.legal.callAmount, table.toCall * DOLLARS, 1e-6))
    problems.push(`rules differ: pot $${pot}, call $${view.legal.callAmount}`);

  const began = performance.now();
  let advice;
  try {
    advice = advise(view);
  } catch (e) {
    return {lines: [`BROKEN ${spot.id}: ${e.message}`], broken: true};
  }
  const ms = performance.now() - began;

  const {best, options, numbers} = advice;
  const move = best.type === 'raise' && !view.toMatch ? 'bet' : best.type;
  const verdict = spot.bad.includes(move) ? 'wrong' : spot.good.includes(move) ? 'right' : 'fine';
  if (best.type === 'raise') {
    const call = view.legal.callAmount;
    const share = (best.to - view.toMatch) / (pot + call);
    notes.push(`${Math.round(share * 100)}% pot`);
    if (spot.tooBig && share > spot.tooBig) problems.push(`bet of ${Math.round(share * 100)}% pot is far too big`);
    else if (spot.size && move === 'bet' && !near(share, Math.min(Math.max(share, spot.size[0]), spot.size[1]), 0.03))
      notes.push('size outside the usual range');
  }

  // Things that must hold for any advice, whatever the strategy.
  const legal = (a) =>
    a.type === 'fold'
      ? view.legal.canFold
      : a.type === 'check'
        ? view.legal.canCheck
        : a.type === 'call'
          ? view.legal.callAmount > 0
          : view.legal.raise && a.to >= view.legal.raise.min && a.to <= view.legal.raise.max && Number.isInteger(a.to);
  for (const o of options) if (!legal(o.action)) problems.push(`illegal option ${describe(o.action)}`);
  const chosen = options.find((o) => describe(o.action) === describe(best));
  if (!chosen) problems.push('best play is not among the options');
  if (
    !near(
      options.reduce((x, o) => x + o.frequency, 0),
      1,
      0.02,
    )
  )
    problems.push('frequencies do not add to 1');
  // moves that balanced play mixes are worth the same in theory; a gap between them is solver noise
  const top = Math.max(...options.map((o) => (o.frequency > 0.25 ? 0 : o.expectedValue)), chosen?.expectedValue ?? 0);
  if (chosen && top - chosen.expectedValue > Math.max(0.5, pot * 0.03))
    problems.push(`best is $${(top - chosen.expectedValue).toFixed(2)} worse than another option`);
  const fold = options.find((o) => o.action.type === 'fold');
  if (fold && !near(fold.expectedValue, 0, 1e-6)) problems.push('folding is not worth 0');
  for (const o of options)
    if (chosen && o.frequency > 0.15 && chosen.expectedValue - o.expectedValue > Math.max(2, 0.08 * pot))
      problems.push(
        `plays ${describe(o.action)} ${Math.round(o.frequency * 100)}% of the time, though it costs $${(chosen.expectedValue - o.expectedValue).toFixed(1)}`,
      );
  if (table.toCall && numbers.potOdds !== null && !near(numbers.potOdds, table.price, 0.006))
    problems.push(`pot odds ${numbers.potOdds.toFixed(3)}, should be ${table.price.toFixed(3)}`);
  if (!table.toCall && numbers.potOdds) problems.push('pot odds given with nothing to call');
  if (spot.nuts && numbers.equity !== null && numbers.equity < 0.999)
    problems.push(`the nuts shown with ${numbers.equity} equity`);
  if (spot.range && spot.range !== 'any' && numbers.equity !== null)
    notes.push(
      `equity ${numbers.equity.toFixed(2)} vs ${equity(spot.cards, spot.range, spot.board).toFixed(2)} on my range`,
    );

  const text = [advice.why, ...advice.details, ...advice.steps.flatMap((s) => [s.question, s.answer])];
  if (!advice.why) problems.push('no reason given');
  if (!advice.steps.length) problems.push('no hint steps');
  for (const t of text) {
    if (/undefined|NaN|null|Infinity/.test(t)) problems.push(`broken text: ${t}`);
    try {
      toneSegments(t);
    } catch (e) {
      problems.push(e.message);
    }
  }

  // The same situation with the suits renamed must get the same play.
  const swap = {c: 'h', h: 's', s: 'd', d: 'c'};
  const twin = advise(
    viewFor(
      toState(spot, table, (s) => swap[s]),
      view.seat,
    ),
  );
  if (describe(twin.best) !== describe(best) && !advice.isCloseCall)
    problems.push(`renaming suits changes the play to ${describe(twin.best)}`);

  if (verdict !== 'right' || problems.length || show) {
    lines.push(
      `${verdict.toUpperCase().padEnd(6)} ${spot.id} [${spot.certainty}] says ${describe(best)}${advice.isCloseCall ? ' (close)' : ''}, wants ${spot.good.join(' or ')}; ${[advice.source, `${ms.toFixed(0)} ms`, ...notes].join(', ')}`,
    );
    for (const p of problems) lines.push(`         ! ${p}`);
    if (verdict !== 'right') lines.push(`         because ${spot.why}`);
  }
  if (show) {
    lines.push(
      `         ${options.map((o) => `${describe(o.action)} $${o.expectedValue.toFixed(2)} ${(o.frequency * 100).toFixed(0)}%`).join(' | ')}`,
    );
    lines.push(`         ${JSON.stringify(numbers)}`);
    for (const t of text) lines.push(`         > ${t}`);
  }
  return {lines, verdict, broken: problems.length > 0};
}

const tally = {right: 0, fine: 0, wrong: 0, broken: 0};
const spots = SPOTS.filter((s) => s.id.includes(only));
for (const {lines, verdict, broken} of await onEveryCore(import.meta.url, spots, grade)) {
  for (const line of lines) console.log(line);
  if (verdict) tally[verdict]++;
  if (broken) tally.broken++;
}
console.log(tally);
process.exitCode = tally.wrong || tally.broken ? 1 : 0;
