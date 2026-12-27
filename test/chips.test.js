import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderSound, TAKES} from '../src/app/foley.ts';
import {chipCount, chipsBehind, chipsFor, stacked} from '../src/ui/table/chips.ts';

const worth = (chips) => chips.reduce((sum, {value, count}) => sum + value * count, 0);

test('chips always add up to the dollars they stand for', () => {
  for (let amount = 0; amount <= 2000; amount++)
    for (const chips of [chipsFor(amount), chipsBehind(amount)]) {
      assert.equal(worth(chips), amount);
      assert.ok(chips.every(({count}) => Number.isInteger(count) && count >= 0));
    }
});

test('a bet is made with few chips, a full stack is mostly red', () => {
  assert.deepEqual(stacked(chipsFor(12), 6, 2), [[5, 5, 1, 1]]);
  assert.deepEqual(
    stacked(chipsFor(200), 6, 2).map((column) => column.length),
    [6, 2],
  );
  const stack = chipsBehind(200);
  assert.ok(stack.find(({value}) => value === 5).count > chipCount(stack) / 2);
  assert.deepEqual(stacked(chipsFor(0), 6, 2), []);
});

test('your chips up to $400 fit the five columns next to your cards', () => {
  for (let amount = 1; amount <= 400; amount++)
    assert.equal(stacked(chipsBehind(amount), 10, 5).flat().length, chipCount(chipsBehind(amount)), `$${amount}`);
});

test('every sound is clean: no clipping, no click at the end', () => {
  for (const name of ['chip', 'card', 'flip', 'slide', 'knock'])
    for (let take = 0; take < TAKES; take++) {
      const samples = renderSound(name, take, 48000);
      assert.ok(
        samples.every((sample) => Math.abs(sample) <= 1.0001),
        name,
      );
      assert.ok(Math.max(...samples) > 0.3 && Math.abs(samples.at(-1)) < 1e-6, name);
    }
});
