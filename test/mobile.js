// Run with Playwright. The app fits an iPhone: at the smallest (320×568), an iPhone SE's (375×667), a common (390×844) and the largest (440×956)
// screen, with 2, 6 and 9 players, every control is on screen, unclipped and at least 44 px to tap; the coach is clear of
// your cards, the plates are clear of each other and of the board, no bet is covered or covers a card, and nothing scrolls. Then hands are played through
// the screen itself, tap by tap, hints and all, with no page errors, and a reload finds the game as it was.
import assert from 'node:assert/strict';
import open, {launch} from './support/app.js';

const SIZES = [
  [320, 568],
  [375, 667],
  [390, 844],
  [440, 956],
];

/** what sits wrong on the screen as it stands */
function layoutProblems() {
  const out = [];
  const [W, H] = [innerWidth, innerHeight];
  if (document.documentElement.scrollWidth > W) out.push('page scrolls sideways');
  if (document.documentElement.scrollHeight > H) out.push('page scrolls');
  // the Home Screen's fix for WebKit bug 301108 (app.css) needs a root free to grow: no overflow: hidden
  for (const root of [document.documentElement, document.body])
    if (getComputedStyle(root).overflowY !== 'visible')
      out.push(root.tagName + ' clips: the Home Screen keeps a dead strip');
  const sheetOpen = !!document.getElementById('sheet');
  for (const el of document.querySelectorAll('button, [role=radio]')) {
    const inSheet = !!el.closest('#sheet');
    if (!el.checkVisibility() || (!inSheet && sheetOpen)) continue;
    const r = el.getBoundingClientRect();
    const name = el.id ? '#' + el.id : el.textContent.trim().slice(0, 20) || el.getAttribute('aria-label');
    if (r.left < -0.5 || r.right > W + 0.5) out.push(`${name} off screen sideways`);
    if (!inSheet && (r.top < 0 || r.bottom > H)) out.push(`${name} off screen`);
    // a seat's plate is 36 px tall with a touch area 4 px past it on each side
    const reach = el.classList.contains('plate') ? 8 : 0;
    if (Math.min(r.width, r.height) + reach < 43.5)
      out.push(`${name} too small to tap (${Math.round(r.width)}×${Math.round(r.height)})`);
    if (!reach && el.scrollWidth > el.clientWidth + 1) out.push(`${name} text clipped`);
  }
  const box = (selector) => document.querySelector(selector)?.getBoundingClientRect();
  const meet = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const plates = [...document.querySelectorAll('.plate')].map((el) => el.getBoundingClientRect());
  plates.forEach((a, i) =>
    plates.slice(i + 1).forEach((b, j) => meet(a, b) && out.push(`plates ${i} and ${i + j + 1} meet`)),
  );
  for (const line of document.querySelectorAll('.plate .name, .plate .stack'))
    if (line.scrollWidth > line.clientWidth + 1) out.push(`${line.textContent} does not fit its plate`);
  const cards = [...document.querySelectorAll('.boardCard, .holeCard')].map((el) => el.getBoundingClientRect());
  plates.forEach((plate, i) =>
    cards.forEach((card, j) => meet(plate, card) && out.push(`plate ${i} covers card ${j}`)),
  );
  // every bet in full view: clear of the cards, the pot and the other bets
  const chips = [...document.querySelectorAll('.seat .chip')].map((el) => el.getBoundingClientRect());
  const pot = box('#pot');
  chips.forEach((chip, i) => {
    if (cards.some((card) => meet(chip, card))) out.push(`bet ${i} meets a card`);
    if (pot && meet(chip, pot)) out.push(`bet ${i} meets the pot`);
    chips.slice(i + 1).forEach((other, j) => meet(chip, other) && out.push(`bets ${i} and ${i + j + 1} meet`));
  });
  const tab = box('#barTab');
  if (tab && tab.top < box('#hole').bottom - 2) out.push('the tab covers your cards');
  const [coach, hole, header] = [box('.coach'), box('#hole'), box('.header')];
  if (coach && hole && coach.top < hole.bottom - 2)
    out.push(`the coach covers your cards by ${hole.bottom - coach.top}`);
  if (coach && header && coach.top < header.bottom) out.push('the coach runs under the header');
  return out;
}

const browser = await launch();
try {
  const problems = [];
  await Promise.all(
    SIZES.map(async ([width, height]) => {
      const p = await browser.newPage({viewport: {width, height}, hasTouch: true});
      p.on('pageerror', (e) => problems.push(`${width}×${height}: ${e.message}`));
      await open(p);
      const look = async (what) => {
        await p.waitForTimeout(350);
        for (const found of await p.evaluate(layoutProblems)) problems.push(`${width}×${height} ${what}: ${found}`);
      };
      await look('home');
      for (const players of [2, 6, 9]) {
        // everyone has called a bet on the river
        await p.evaluate((players) => {
          T.pace.scale = 0.02;
          Object.assign(T.settings, {players, learning: 'optimal'});
          T.startNewGame(players);
          T.leaveTable();
          let game = JSON.parse(JSON.stringify(T.table.game));
          const goesOn = () => game.street !== 'river' || game.turn !== T.HUMAN || !game.toMatch;
          while (goesOn()) {
            const legal = T.legalActions(game);
            const bets = game.street === 'river' && game.turn !== T.HUMAN && !game.toMatch;
            game = T.applyAction(
              game,
              bets ? {type: 'raise', to: 18} : legal.canCheck ? {type: 'check'} : {type: 'call'},
            );
          }
          T.table.game = game;
          T.openTable();
        }, players);
        await p.waitForFunction(() => T.coach.advice, null, {timeout: 20000});
        await look(`${players} players, a bet everyone called`);
        // the hand ends with the coach off, and many moves on the tab
        await p.evaluate(() => {
          T.leaveTable();
          T.settings.learning = 'off';
          let game = JSON.parse(JSON.stringify(T.table.game));
          while (!game.result) game = T.applyAction(game, {type: 'call'});
          const move = {yours: {type: 'call'}, coach: {type: 'fold'}, cost: 3, good: false, facingBet: true, most: 200};
          T.table.moves = ['preflop', 'flop', 'turn', 'river', 'river'].map((street) => ({street, ...move}));
          T.table.game = game;
          T.openTable();
        });
        await p.locator('#barTab').waitFor();
        await look(`${players} players, the tab`);
        // every hand open, the folded ones too
        for (const learning of ['off', 'optimal']) {
          await p.evaluate(
            ({players, learning}) => {
              T.leaveTable();
              Object.assign(T.settings, {learning, showHands: true});
              T.startNewGame(players);
              T.leaveTable();
              let game = JSON.parse(JSON.stringify(T.table.game));
              while (!game.result) game = T.applyAction(game, {type: 'fold'});
              Object.assign(T.table, {game, pot: 'middle'});
              T.openTable();
            },
            {players, learning},
          );
          await p.locator('#continue').waitFor();
          await look(`${players} players, ${learning}, every hand open`);
          const open = () => p.locator('.seat .card [data-card]').count();
          if ((await open()) !== 2 * (players - 1)) problems.push(`${players} players: not every hand is open`);
          const covered = await p.evaluate(() => {
            const cards = [...document.querySelectorAll('.seat .cards')].map((el) => el.getBoundingClientRect());
            return cards.some((a, i) =>
              cards.some(
                (b, j) => i < j && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom,
              ),
            );
          });
          if (covered)
            problems.push(`${width}×${height}, ${players} players, ${learning}: open hands cover each other`);
          await p.locator('#continue').tap();
          await p.locator('#barTab').waitFor();
          await look(`${players} players, ${learning}, every hand open under the tab`);
          await p.evaluate(() => (T.settings.showHands = false));
          await p.waitForTimeout(350);
          if (await open()) problems.push(`${players} players: hands stay open with the setting off`);
        }
        for (const learning of ['off', 'hints', 'optimal']) {
          // to the first decision with a board, nobody folding before it
          await p.evaluate(
            ({players, learning}) => {
              T.pace.scale = 0.02;
              Object.assign(T.settings, {players, learning});
              T.startNewGame(players);
              T.leaveTable();
              let game = JSON.parse(JSON.stringify(T.table.game));
              while (game.street === 'preflop' || game.turn !== T.HUMAN) {
                const legal = T.legalActions(game);
                game = T.applyAction(game, legal.canCheck ? {type: 'check'} : {type: 'call'});
              }
              T.table.game = game;
              T.openTable();
            },
            {players, learning},
          );
          await p.waitForFunction(() => T.coach.advice, null, {timeout: 20000});
          const at = `${players} players, ${learning}`;
          await look(at);
          if (learning !== 'hints') continue;
          await p.locator('#showAnswer').tap();
          await look(`${at}, an answer`);
          await p.evaluate(
            () =>
              (T.table.nudge = {
                action: {type: 'fold'},
                cost: 9,
                reason: 'Folding here gives up about {-$9-} on average, since you win often enough.',
              }),
          );
          await look(`${at}, "Sure?"`);
          await p.evaluate(() => T.dismissNudge());
        }
      }
      for (const sheet of ['menu', 'howTo', 'notes', 'breakdown']) {
        await p.evaluate((name) => T.openSheet(name), sheet);
        await look(sheet);
        await p.evaluate(() => T.closeSheet());
      }
      await p.close();
    }),
  );
  assert.deepEqual([...new Set(problems)], [], 'layout problems');
  console.log('Passed fit');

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
    await p.waitForFunction(() => T.table.tabShown || T.coach.advice, null, {timeout: 20000});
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
  await p.waitForFunction(() => T.coach.advice, null, {timeout: 20000});
  const steps = await p.evaluate(() => T.coach.advice.steps.length);
  for (let i = 0; i < steps; i++) {
    await p.locator('#showAnswer').tap();
    await p.locator('#nextHint').tap();
  }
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
