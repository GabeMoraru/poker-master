// Run with Playwright. The app fits an iPhone: at the smallest (320×568), an iPhone SE's (375×667), a common (390×844) and the largest (440×956)
// screen, with 2, 6 and 9 players, every control is on screen, unclipped and at least 44 px to tap; the coach is clear of
// your cards, the plates are clear of each other and of the board, no bet is covered or covers a card, and nothing scrolls.
import assert from 'node:assert/strict';
import open, {launch, settle} from './support/app.js';

// a page for each number of players, side by side; every state is looked at in every size
const PLAYERS = [2, 6, 9];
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
  const chips = [...document.querySelectorAll('.seat .chip')].map((el) => {
    // its chips stand a little taller than its tag
    const tag = el.getBoundingClientRect();
    const top = Math.min(tag.top, el.querySelector('.chips')?.getBoundingClientRect().top ?? tag.top);
    return new DOMRect(tag.x, top, tag.width, tag.bottom - top);
  });
  const pot = box('#pot');
  chips.forEach((chip, i) => {
    if (cards.some((card) => meet(chip, card))) out.push(`bet ${i} meets a card`);
    if (pot && meet(chip, pot)) out.push(`bet ${i} meets the pot`);
    chips.slice(i + 1).forEach((other, j) => meet(chip, other) && out.push(`bets ${i} and ${i + j + 1} meet`));
  });
  // your hand's name reads on the felt alone: its box has a little air of its own over and under the letters
  const name = box('#handName');
  if (name) {
    const letters = new DOMRect(name.x, name.y + 2, name.width, name.height - 4);
    if ([...cards, ...plates, ...chips].some((other) => meet(letters, other))) out.push("your hand's name is covered");
  }
  // your chips and the pot's stand clear of the rest, and so do the dealer's discards
  const props = {'your stack': '.yourStack .chips', 'the pot pile': '.pile .chips', 'a discard': '.lying .card'};
  for (const [name, selector] of Object.entries(props))
    for (const el of document.querySelectorAll(selector)) {
      const r = el.getBoundingClientRect();
      if (r.right > W || r.left < 0) out.push(`${name} off screen`);
      if ([...cards, ...plates, ...chips].some((other) => meet(r, other))) out.push(`${name} is covered`);
      if (name === 'a discard' && pot && meet(r, pot)) out.push(`${name} meets the pot`);
    }
  const tab = box('#barTab');
  if (tab && tab.top < box('#hole').bottom - 2) out.push('the tab covers your cards');
  const [coach, hole, header] = [box('.coach'), box('#hole'), box('.header')];
  if (coach && hole && coach.top < hole.bottom - 2)
    out.push(`the coach covers your cards by ${hole.bottom - coach.top}`);
  // the card fills the room between your cards and your moves, whatever it says
  const above = coach && hole && coach.top - hole.bottom;
  if (above > 20) out.push(`a gap of ${Math.round(above)} px over the coach`);
  const bar = box('.barSlot');
  if (coach && Math.abs(bar.top - coach.bottom - 8) > 1)
    out.push(`${bar.top - coach.bottom} px between the coach and your moves`);
  if (coach && header && coach.top < header.bottom) out.push('the coach runs under the header');
  return out;
}

/** open hands that cover each other */
function openHandsMeeting() {
  const cards = [...document.querySelectorAll('.seat .cards')].map((el) => el.getBoundingClientRect());
  const covered = cards.some((a, i) =>
    cards.some((b, j) => i < j && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom),
  );
  return covered ? ['open hands cover each other'] : [];
}

const browser = await launch();
try {
  const problems = [];
  await Promise.all(
    PLAYERS.map(async (players) => {
      const p = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true});
      p.on('pageerror', (e) => problems.push(`${players} players: ${e.message}`));
      await open(p);
      const look = async (what, problemsNow = layoutProblems) => {
        for (const [width, height] of SIZES) {
          await p.setViewportSize({width, height});
          await settle(p);
          for (const found of await p.evaluate(problemsNow)) problems.push(`${width}×${height} ${what}: ${found}`);
        }
      };
      if (players === PLAYERS[0]) await look('home');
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
      await p.waitForFunction(() => T.coach.advice, null, {timeout: 60000});
      await look(`${players} players, a bet everyone called`);
      // the hand ends with the coach off, and many moves on the tab
      await p.evaluate(() => {
        T.leaveTable();
        T.settings.learning = 'off';
        let game = JSON.parse(JSON.stringify(T.table.game));
        while (!game.result) game = T.applyAction(game, {type: 'call'});
        const move = {yours: {type: 'call'}, coach: {type: 'fold'}, good: false, big: true, facingBet: true, most: 200};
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
        await look(`${players} players, ${learning}`, openHandsMeeting);
        await p.locator('#continue').tap();
        await p.locator('#barTab').waitFor();
        await look(`${players} players, ${learning}, every hand open under the tab`);
        await p.evaluate(() => (T.settings.showHands = false));
        await settle(p);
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
        await p.waitForFunction(() => T.coach.advice, null, {timeout: 60000});
        const at = `${players} players, ${learning}`;
        await look(at);
        if (learning !== 'hints') continue;
        const steps = await p.evaluate(() => T.coach.advice.steps.length);
        for (let i = 1; i <= steps; i++) {
          await p.locator('.choice, #showAnswer').first().tap();
          await look(`${at}, answer ${i}`);
          await p.locator('#nextHint').tap();
          await look(`${at}, after answer ${i}`);
        }
        await p.evaluate(
          () =>
            (T.table.nudge = {
              action: {type: 'fold'},
              cost: 9,
              reason: 'Folding is {-rarely right-} here.',
            }),
        );
        await look(`${at}, "Sure?"`);
        await p.evaluate(() => T.dismissNudge());
      }
      // only one opponent is left: everyone still in keeps their place
      await p.evaluate(
        ({players}) => {
          T.leaveTable();
          T.settings.learning = 'optimal';
          const stacks = [9, 1000];
          T.table.game = T.dealHand({players: 2, button: 0, stacks, chairs: [0, players - 1], tableSize: players});
          T.openTable();
        },
        {players},
      );
      await p.waitForFunction(() => T.coach.advice, null, {timeout: 60000});
      await look(`${players} players, two left`);
      for (const won of [true, false]) {
        await p.evaluate((won) => {
          T.leaveTable();
          const game = JSON.parse(JSON.stringify(T.table.game));
          game.result = {net: [0, 0], pots: [], showdown: false};
          game.seats.forEach((seat, i) => (seat.stack = (i === 0) === won ? 1800 : 0));
          Object.assign(T.table, {game, pot: 'paid', tabShown: true, ended: true});
          T.openTable();
        }, won);
        await p.locator('#gameOver').waitFor();
        await look(`${players} players, ${won ? 'won' : 'lost'}`);
      }
      await p.evaluate(() => T.startNewGame(1));
      if (players === PLAYERS.at(-1))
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
} finally {
  await browser.close();
}
