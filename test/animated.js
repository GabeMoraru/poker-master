// Run with Playwright, at real speed. Nothing in the app appears, disappears, moves or changes without an animation: a
// watcher (support/watchMotion.js) compares every frame with the one before, while each part of the app is used and while
// buttons are tapped at random, so a part added later is watched too. Then all of it again with reduced motion, where
// nothing need move but everything must still fade. A new screen or sheet that takes a gesture to reach gets a step here.
import assert from 'node:assert/strict';
import open, {launch, setAnimationSpeed, settle} from './support/app.js';
import {watchMotion} from './support/watchMotion.js';

const RANDOM_TAPS = 45;
/** longer than the Home Screen guide's clip */
const CLIP_MS = 13000;

const setUp = (p, settings) => p.evaluate((settings) => Object.assign(T.settings, settings), settings);
const waitFor = (p, condition) => p.waitForFunction(condition, null, {timeout: 60000});
/** the next hand, with cards of your choosing, already played up to `moves` */
async function dealNext(p, {players = 6, button = 0, moves, stacks, yours = ['AS', 'AH']}) {
  await p.evaluate(
    async ({players, button, moves, stacks, yours}) => {
      const holes = {0: yours, 1: ['KD', 'KC']};
      const now = JSON.parse(JSON.stringify(T.table.game));
      const {chairs, tableSize} = now.players === players ? now : {};
      const board = ['2S', '7D', '9C', 'JH', '3S'];
      let game = T.dealHand({players, button, holes, board, stacks, chairs, tableSize});
      game.handNumber = T.table.game.handNumber + 1;
      // someone may have gone out before: a table of another size starts with new opponents
      if (now.players !== players) {
        T.table.reads = T.noReads(players);
        T.table.characters = T.castCharacters(players, 'easy', 1);
      }
      T.commit(game);
      await new Promise(requestAnimationFrame);
      for (const move of moves) game = T.applyAction(game, move);
      T.commit(game);
    },
    {players, button, moves, stacks, yours},
  );
  await settle(p);
}
/** to the end of the hand, if it has not got there by itself */
const skip = (p) => p.evaluate(() => document.getElementById('skip')?.click());
const FOLD = {type: 'fold'};

/** ways through the app, each on a page of its own: `step` names what is being used, `tap` taps and lets it settle */
const JOURNEYS = {
  async coach({p, step, tap}) {
    await setUp(p, {learning: 'hints', players: 6});
    await step('a new game', () => tap('#deal'));
    await step('hints', async () => {
      await dealNext(p, {moves: [{type: 'raise', to: 10}, FOLD, FOLD]});
      await waitFor(p, () => T.coach.advice);
      const steps = await p.evaluate(() => T.coach.advice.steps.length);
      for (let i = 0; i < steps; i++) {
        await p.locator('.choice, #showAnswer').first().tap();
        await settle(p);
        await tap('#nextHint');
      }
      await tap('#showMove');
    });
    await step('the breakdown', async () => {
      await tap('#breakdown');
      await p.keyboard.press('Escape');
    });
    await step('bet sizes', async () => {
      for (const size of await p.locator('.size').all()) {
        await size.tap();
        await settle(p);
      }
      await tap('#sizeDown');
      await tap('#sizeUp');
    });
    await step('switching the coach', async () => {
      for (let i = 0; i < 3; i++) await tap('#learning');
    });
    await step('"Sure?"', async () => {
      await tap('#fold');
      await tap('#rethink');
      await tap('#fold');
      await tap('#playAnyway');
    });
    await step('skipping to the end', async () => {
      await skip(p);
      await p.locator('#nextHand').waitFor();
      await tap('#nextHand');
    });
  },

  async hands({p, step, tap}) {
    await setUp(p, {learning: 'off', players: 6});
    await tap('#deal');
    for (const learning of ['optimal', 'off'])
      await step(`a showdown, coach ${learning}`, async () => {
        await setUp(p, {learning});
        await dealNext(p, {moves: [FOLD, FOLD, FOLD]});
        // checked and called down to the river
        for (;;) {
          await waitFor(p, () => T.table.tabShown || (T.yourTurn() && !T.table.settling));
          if (await p.evaluate(() => T.table.tabShown)) break;
          await p.locator('#check, #call').first().tap();
        }
        await tap('#nextHand');
      });
    await step('everyone all in', async () => {
      await dealNext(p, {players: 2, button: 1, moves: [{type: 'raise', to: 200}]});
      await tap('#call');
      await p.locator('#nextHand').waitFor();
    });
    await step('every hand open', async () => {
      await setUp(p, {showHands: true});
      await dealNext(p, {moves: [{type: 'raise', to: 10}, FOLD, FOLD]});
      await tap('#fold');
      await skip(p);
      await tap('#continue');
      await setUp(p, {showHands: false});
    });
    await step('another table size', async () => {
      for (const players of [9, 2, 6]) {
        await setUp(p, {players});
        await p.evaluate(() => T.startNewGame(5));
        await settle(p);
      }
    });
  },

  async 'the end of a game'({p, step, tap}) {
    await setUp(p, {learning: 'off', players: 3});
    await tap('#deal');
    const allIn = async (hand) => {
      await dealNext(p, hand);
      await p.locator('#nextHand').waitFor();
      await tap('#nextHand');
    };
    await step('a player goes out', async () => {
      await allIn({players: 3, stacks: [200, 30, 200], moves: [{type: 'raise', to: 30}, {type: 'call'}, FOLD]});
      assert.deepEqual(await p.evaluate(() => T.table.game.chairs), [0, 2], 'the one without chips is out');
      assert.equal(await p.locator('.seat').count(), 2, 'their seat stays empty');
    });
    const moves = [{type: 'raise', to: 60}, {type: 'call'}];
    await step('you win the game', async () => {
      await allIn({players: 2, stacks: [200, 60], moves});
      assert.equal(await p.locator('#gameOver').getAttribute('data-won'), 'true');
      await tap('#playAgain');
    });
    await step('you lose the game', async () => {
      assert.equal(await p.evaluate(() => T.table.game.players), 3, 'everyone is back for a new game');
      await allIn({players: 2, stacks: [60, 200], moves, yours: ['QS', 'QH']});
      assert.equal(await p.locator('#gameOver').getAttribute('data-won'), 'false');
      await tap('#leaveGame');
      assert.equal(await p.locator('#resume').count(), 0, 'nothing to resume');
    });
  },

  async sheets({p, step, tap}) {
    await setUp(p, {learning: 'optimal', players: 2});
    await step('how to play', async () => {
      await tap('#howTo');
      await tap('#closeSheet');
    });
    await tap('#deal');
    await step("a player's notes", async () => {
      await p.locator('.plate').last().tap();
      await settle(p);
      await tap('#closeSheet');
    });
    await step('a hand that ends while the notes are open', async () => {
      await p.evaluate(() => {
        T.table.reads = T.noReads(2);
        T.openSheet('notes');
      });
      await settle(p);
      for (let i = 0; i < 2; i++) {
        await dealNext(p, {players: 2, button: 1, moves: [FOLD]});
        await waitFor(p, () => T.table.tabShown);
        await settle(p);
      }
      await tap('#closeSheet');
    });
    await step('the menu', async () => {
      await tap('#menu');
      for (const option of await p.locator('#sheet .choice button').all()) {
        await option.tap();
        await settle(p);
      }
      for (const sheet of ['#openNotes', '#openHowTo', '#openHomeScreenGuide']) {
        await tap(sheet);
        if (sheet === '#openHomeScreenGuide') await p.waitForTimeout(CLIP_MS);
        await tap('#closeSheet');
        await tap('#menu');
      }
    });
    await step('home and back', async () => {
      await tap('#goHome');
      await tap('#resume');
      await tap('#menu');
      await tap('#newGame');
    });
  },

  async 'random taps'({p, step, tap}) {
    await setUp(p, {learning: 'hints', players: 6});
    await tap('#deal');
    let seed = 7;
    for (let i = 0; i < RANDOM_TAPS; i++) {
      seed = (seed * 48271) % 2147483647;
      const button = await p.evaluateHandle((seed) => {
        const inside = document.getElementById('sheet') ?? document;
        const buttons = [...inside.querySelectorAll('button:enabled')].filter((el) => !el.closest('[inert]'));
        return buttons[seed % buttons.length];
      }, seed);
      const name = await button.evaluate((el) => el?.id || el?.textContent.trim());
      // not waiting for the last one to finish: taps come at any time
      await step(`${i}, ${name}`, () => button.evaluate((el) => el?.click()), {settled: false});
      await p.waitForTimeout(100 + (seed % 500));
    }
  },
};

const browser = await launch();
try {
  const problems = [];
  const go = async (journey, reducedMotion) => {
    const where = `${reducedMotion === 'reduce' ? 'reduced motion, ' : ''}${journey}`;
    const p = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true, reducedMotion});
    p.setDefaultTimeout(60000);
    p.on('pageerror', (e) => problems.push(`${where}: ${e.message}`));
    await open(p);
    await setAnimationSpeed(p, 1);
    await settle(p);
    const watcher = await watchMotion(p);
    const step = async (what, act, {settled = true} = {}) => {
      await watcher.during(what);
      await act();
      if (settled) await settle(p);
    };
    const tap = async (selector) => {
      await p.locator(selector).tap();
      await settle(p);
    };
    try {
      await JOURNEYS[journey]({p, step, tap});
    } catch (error) {
      problems.push(`${where}: ${error.message}`);
    }
    problems.push(...(await watcher.found()).map((what) => `${where}: ${what}`));
    if ((await watcher.frames()) < 50) problems.push(`${where}: too few frames seen to tell`);
    await p.close();
  };
  await Promise.all(Object.keys(JOURNEYS).flatMap((journey) => [go(journey, 'no-preference'), go(journey, 'reduce')]));
  for (const problem of problems) console.log(problem); // the test runner shows only this
  assert.deepEqual(problems, [], 'changes with no animation');
  console.log('Passed animated: everything that appears, moves, changes or leaves is animated');
} finally {
  await browser.close();
}
