// Plays hands with random actions and checks every piece of advice for things that can never be right.
// Run: node tests/coach-check/fuzz.mjs [hands] [first seed] [preflop]   (preflop: only that street, which is quick)
import process from 'node:process';
import {onEveryCore} from './cores.mjs';
import {equity} from './equity.mjs';
import {applyAction, dealHand, legalActions, STACK} from '../../src/model/game.ts';
import {viewFor} from '../../src/model/view.ts';
import {advise} from '../../src/model/coach.ts';
import {noReads} from '../../src/model/reads.ts';

const hands = Number(process.argv[2] ?? 60);
const first = Number(process.argv[3] ?? 1);
const preflopOnly = process.argv[4] === 'preflop';
const makeDice = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** plays one hand: what it found wrong, by kind */
function playHand(seed) {
  const found = new Map();
  let asked = 0,
    slowest = 0;
  const dice = makeDice(seed);
  const players = [2, 6, 9, 3, 4, 5, 7, 8][seed % 8];
  // in half of the hands the stacks are uneven: some have lost most of their chips, some have won others'
  const luck = makeDice(seed + 1e6);
  const uneven = luck() < 0.5;
  const stacks = Array.from({length: players}, () => {
    const kind = luck();
    if (!uneven || kind < 0.3) return STACK;
    return Math.ceil(STACK * (kind < 0.7 ? luck() ** 2 : 1 + 4 * luck()));
  });
  let state = dealHand({players, button: Math.floor(dice() * players), randomState: seed, stacks});
  const path = [];
  while (state.turn !== null && !(preflopOnly && state.street !== 'preflop')) {
    const seat = state.turn;
    const legal = legalActions(state);
    const pot = state.seats.reduce((x, s) => x + s.total, 0);
    if (preflopOnly || state.street !== 'preflop') {
      const view = viewFor(state, seat);
      const report = (kind, detail) => {
        const list = found.get(kind) ?? [];
        list.push(
          `seed ${seed}: ${players} players, ${view.hole.join('')} on ${view.board.join('')}, ${path.join(' ')} | ${detail}`,
        );
        found.set(kind, list);
      };
      asked++;
      const began = performance.now();
      let a;
      try {
        a = advise(view);
      } catch (e) {
        report('crash', e.message);
      }
      slowest = Math.max(slowest, performance.now() - began);
      if (a) {
        const best = a.options[0];
        const words = [a.why, ...a.details, ...a.steps.flatMap((s) => [s.question, s.answer])];
        const all = words.join(' ');
        if (/undefined|NaN|Infinity|null/.test(all)) report('broken text', all);
        for (const o of a.options) {
          if (!Number.isFinite(o.expectedValue)) report('value is not a number', JSON.stringify(o));
          if (o.frequency > 0.15 && best.expectedValue - o.expectedValue > Math.max(2, 0.08 * pot))
            report(
              'a costly option is played often',
              `${JSON.stringify(o.action)} ${(o.frequency * 100).toFixed(0)}% of the time, $${(best.expectedValue - o.expectedValue).toFixed(1)} worse than ${JSON.stringify(best.action)}`,
            );
          // Nothing can win more than the pot plus what the others still have.
          const cap =
            pot +
            view.seats.reduce(
              (x, s, i) => x + (i === seat || s.folded ? 0 : Math.min(s.stack, view.seats[seat].stack)),
              0,
            );
          if (o.expectedValue > cap + 0.5)
            report('value above everything there is to win', `$${o.expectedValue.toFixed(1)} of $${cap}`);
        }
        const {equity: eq, potOdds} = a.numbers;
        if (a.best.type === 'raise') {
          const {min, max} = legal.raise ?? {min: Infinity, max: -Infinity};
          if (a.best.to < min || a.best.to > max || !Number.isInteger(a.best.to))
            report('illegal size', JSON.stringify(a.best));
          const share = (a.best.to - state.toMatch) / (pot + legal.callAmount);
          // moving all in is normal for up to 20 big blinds, or 40 over a raise
          if (share > 3 && !(a.best.to === max && max <= (state.raises ? 80 : 40)))
            report('a raise of more than three pots', `${JSON.stringify(a.best)} into $${pot}`);
        }
        const bestValue = Math.max(...a.options.map((o) => o.expectedValue));
        if (bestValue - best.expectedValue > Math.max(1, 0.05 * pot))
          report(
            'the pick is worth less than another option',
            a.options.map((o) => `${o.action.type}${o.action.to ?? ''} $${o.expectedValue.toFixed(1)}`).join(', '),
          );
        // before the flop, `numbers.equity` is against the raiser alone, so it says little once others are in too
        const against = view.seats.filter(
          (s, i) => i !== seat && !s.folded && view.log.some((move) => move.seat === i),
        ).length;
        if (state.street === 'preflop' && potOdds !== null && against > 1 && /would win about/.test(all))
          report(
            'words: win chance ignores the callers',
            a.details.find((line) => /would win about/.test(line)),
          );
        if (
          a.best.type === 'fold' &&
          eq !== null &&
          potOdds !== null &&
          eq > potOdds + 0.2 &&
          (state.street !== 'preflop' || against < 2)
        )
          report(
            'folds with far more equity than the price needs',
            `${(eq * 100).toFixed(0)}% for ${(potOdds * 100).toFixed(0)}%, ${a.why}`,
          );
        if (a.best.type === 'call' && eq !== null && potOdds !== null && eq < potOdds - 0.12)
          report(
            'calls with far less equity than the price needs',
            `${(eq * 100).toFixed(0)}% for ${(potOdds * 100).toFixed(0)}%, ${a.why}`,
          );
        if (/big blinds/.test(all))
          report('words: big blinds instead of dollars', all.match(/[^.]*big blinds[^.]*/)[0]);
        const showdownCall = a.options.find((o) => o.action.type === 'call');
        if (
          state.street === 'river' &&
          showdownCall &&
          eq !== null &&
          view.seats.filter((s, i) => i !== seat && !s.folded).length === 1
        ) {
          // On the river a call ends the hand, so its value follows from the equity and the price.
          const call = legal.callAmount;
          const value = eq * (pot + call) - call;
          if (
            Math.abs(value - showdownCall.expectedValue) > 0.03 * (pot + call) + 0.3 &&
            legal.callAmount === view.toMatch - view.seats[seat].bet
          )
            report(
              'river call value contradicts the equity',
              `$${showdownCall.expectedValue.toFixed(1)}, but ${(eq * 100).toFixed(0)}% of $${pot + call} less $${call} is $${value.toFixed(1)}`,
            );
        }
        if (view.board.length === 5) {
          const low = (cards) => cards.map((c) => c[0] + c[1].toLowerCase()).join('');
          const rest = 'AKQJT98765432'
            .split('')
            .flatMap((r) => ['c', 'd', 'h', 's'].map((s) => r + s))
            .filter((c) => !low([...view.hole, ...view.board]).includes(c));
          let worst = 1;
          for (let i = 0; i < rest.length && worst > 0; i++)
            for (let j = i + 1; j < rest.length; j++)
              worst = Math.min(worst, equity(low(view.hole), rest[i] + rest[j], low(view.board)));
          if (
            worst === 1 &&
            (a.best.type === 'fold' || a.best.type === 'check' || (a.best.type === 'call' && legal.raise))
          ) {
            const order = Array.from({length: players}, (_, i) => (state.button + 1 + i) % players).filter(
              (s) => !state.seats[s].folded && state.seats[s].stack > 0,
            );
            if (a.best.type !== 'check' || order.at(-1) === seat)
              report('the nuts not bet or raised', JSON.stringify(a.best));
          }
          if (worst === 0.5 && a.best.type === 'fold') report('folds a hand that cannot lose', '');
        }
        // the words stand beside a bar of these two numbers, in whole percents
        const [win, need] = [eq, potOdds].map((share) => Math.round((share ?? 0) * 100));
        if (/Too expensive/.test(a.why) && view.board.length && win >= need)
          report('words: "too expensive" beside a bar that is not', `${a.why} ${win}% for ${need}%`);
        if (/more often than you need|price looks fine/.test(a.why) && win < need)
          report('words: a fine price beside a bar that is not', `${a.why} ${win}% for ${need}%`);
        if (view.board.length === 5 && /draws have to pay|protect it|outdraw|catch up|more bets are coming/.test(all))
          report(
            'words: talks about future cards on the river',
            all.match(/[^.]*(draws have to pay|protect it|outdraw|catch up|more bets are coming)[^.]*/)[0],
          );
        if (a.best.type === 'raise' && /so check more/.test(all) && !a.isCloseCall)
          report('words: says check more, then bets', a.why);
        if (a.best.type === 'check' && /betting is easier/.test(all) && !a.isCloseCall)
          report('words: says betting is easier, then checks', a.why);
        if (potOdds !== null && eq !== null && eq < 0.35 && /You beat that \{\+/.test(all))
          report('words: a losing share printed as good news', all.match(/You beat that[^.]*/)[0]);
        if (
          a.best.type === 'raise' &&
          a.numbers.equityWhenCalled !== null &&
          /worse pairs still call/.test(all) &&
          a.numbers.equityWhenCalled < 0.5
        )
          report('words: value reason for a bluff', a.why);
        if (/smaller pair/.test(all) && eq !== null && eq < 0.35 && /pair, |pocket /.test(a.steps[0]?.answer ?? ''))
          report(
            'words: "a smaller pair" that beats yours',
            `${a.steps[0].answer} ${a.details.find((d) => /can have/.test(d)) ?? ''}`,
          );
        if (/protect it/.test(a.why) && eq < 0.35)
          report('words: protects a hand that is far behind', `${(eq * 100).toFixed(0)}% equity, ${a.why}`);
        // Habits: the reason must match the play it argues for.
        const reads = noReads(players);
        view.seats.forEach((_, i) => {
          if (i !== seat)
            reads[i] = {...reads[i], hands: 60, facedBet: 40, foldedToBet: seed % 2 ? 36 : 2, couldBet: 40, bet: 13};
        });
        let e = null;
        try {
          e = advise(view, reads).exploit;
        } catch (x) {
          report('crash', `with reads: ${x.message}`);
        }
        if (e && /bluff more/.test(e.text) && e.action.type !== 'raise')
          report('words: habit says bluff more, play is not a bet', `${JSON.stringify(e.action)} ${e.text}`);
        if (e && /skip the bluffs/.test(e.text) && e.action.type === 'raise' && a.numbers.equity < 0.4)
          report('words: habit says skip bluffs, play is a bluff', `${JSON.stringify(e.action)} ${e.text}`);
      }
    }
    const roll = dice();
    let action;
    if (state.street === 'preflop') {
      const live = state.seats.filter((s) => !s.folded).length;
      if (legal.canCheck) action = {type: 'check'};
      else if (roll < 0.15 && legal.raise && state.raises < 3)
        action = {
          type: 'raise',
          to: Math.min(legal.raise.max, Math.max(legal.raise.min, Math.round(state.toMatch * 2.75))),
        };
      else action = roll < 0.4 || live <= 2 ? {type: 'call'} : {type: 'fold'};
    } else if (roll < 0.4 && legal.raise) {
      action = {
        type: 'raise',
        to: Math.min(
          legal.raise.max,
          Math.max(legal.raise.min, Math.round(state.toMatch + pot * [0.2, 0.5, 0.8, 1.3, 9][Math.floor(dice() * 5)])),
        ),
      };
    } else action = legal.canCheck ? {type: 'check'} : roll < 0.85 ? {type: 'call'} : {type: 'fold'};
    path.push(`${seat}${action.type === 'raise' ? `r${action.to}` : action.type[0]}`);
    state = applyAction(state, action);
  }
  return {found, asked, slowest};
}

const found = new Map();
let asked = 0,
  slowest = 0;
const seeds = Array.from({length: hands}, (_, i) => first + i);
for (const hand of await onEveryCore(import.meta.url, seeds, playHand)) {
  asked += hand.asked;
  slowest = Math.max(slowest, hand.slowest);
  for (const [kind, list] of hand.found) found.set(kind, [...(found.get(kind) ?? []), ...list]);
}
for (const [kind, list] of [...found].sort((x, y) => y[1].length - x[1].length)) {
  console.log(`\n${kind} (${list.length} of ${asked})`);
  for (const line of list.slice(0, 3)) console.log(`  ${line}`);
}
console.log(`\n${asked} questions, slowest ${slowest.toFixed(0)} ms`);
process.exitCode = found.size ? 1 : 0;
