// Run with Playwright. Hands played through the screen itself, tap by tap, hints and all, with no page errors; and a
// reload finds the game as it was.
import assert from 'node:assert/strict';
import open, {launch} from './support/app.js';

const browser = await launch();
try {
  const p = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true});
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await open(p);
  await p.evaluate(() => {
    T.pace.scale = 0.02;
    Object.assign(T.settings, {players: 6, learning: 'optimal', difficulty: 'medium'});
  });
  await p.locator('#deal').tap();
  const HANDS = 5;
  let moves = 0;
  for (let hands = 0; hands < HANDS;) {
    await p.waitForFunction(() => T.table.tabShown || T.coach.advice, null, {timeout: 60000});
    if (await p.evaluate(() => T.table.tabShown)) {
      hands++;
      if (hands === HANDS) break;
      await p.locator('#nextHand').tap();
      await p.waitForFunction(() => !T.table.tabShown);
      continue;
    }
    const {best, log} = await p.evaluate(() => ({best: T.coach.advice.best, log: T.table.game.log.length}));
    const button = p.locator(`#${best.type}`);
    if (best.type === 'raise')
      assert.equal(await button.getAttribute('data-to'), String(best.to), "the coach's size is set");
    assert.ok(await button.evaluate((el) => el.classList.contains('pick')), "the coach's move is ringed");
    await button.tap();
    await p.waitForFunction((log) => T.table.game.log.length > log || T.table.tabShown, log);
    moves++;
  }
  assert.ok(moves >= HANDS - 1, `${moves} moves`);
  const before = await p.evaluate(() => JSON.stringify(T.tableSnapshot()));
  assert.equal(
    await p.evaluate(() => T.stats.decisions),
    await p.evaluate(() => T.stats.decisionsMatchingCoach),
    'every move matched',
  );
  await p.reload();
  await p.waitForFunction(() => window.T);
  assert.equal(await p.evaluate(() => JSON.stringify(T.tableSnapshot())), before, 'a reload keeps the game');
  await p.locator('#resume').tap();
  await p.locator('#barTab').waitFor();

  // Hints: the questions lead to the move, and a costly move asks first
  await p.evaluate(() => {
    T.settings.learning = 'hints';
    T.startNewGame(3);
  });
  await p.waitForFunction(() => T.coach.advice, null, {timeout: 60000});
  const steps = await p.evaluate(() => T.coach.advice.steps.length);
  for (let i = 0; i < steps; i++) {
    // every other question answered wrong: it says so, and goes on
    const right = await p.evaluate((i) => T.coach.advice.steps[i].choices?.right, i);
    if (right === undefined) await p.locator('#showAnswer').tap();
    else {
      const labels = await p.locator('.choice').count();
      await p
        .locator('.choice')
        .nth(i % 2 ? right : (right + 1) % labels)
        .tap();
      assert.equal(await p.locator('.verdict').getAttribute('data-right'), String(i % 2 === 1), 'the verdict');
    }
    await p.locator('#nextHint').tap();
  }
  assert.equal(await p.locator('.clues dt').count(), steps, 'every clue stands at the end');
  assert.equal(await p.locator('.pick').count(), 0, 'the move waits until you ask');
  await p.locator('#showMove').tap();
  await p.locator('.pick[data-pick]').waitFor();
  await p.locator('.size', {hasText: 'All in'}).tap();
  await p.locator('#raise').tap();
  await p.locator('#rethink').tap();
  assert.equal(await p.evaluate(() => T.yourTurn() && !T.table.nudge), true, 'rethinking keeps the move open');
  await p.locator('#raise').tap();
  await p.locator('#playAnyway').tap();
  await p.waitForFunction(() => T.table.game.seats[0].stack === 0);
  assert.deepEqual(errors, []);
  console.log(`Passed ${HANDS} hands by tap (${moves} moves), a reload, hints and "Sure?"`);
} finally {
  await browser.close();
}
