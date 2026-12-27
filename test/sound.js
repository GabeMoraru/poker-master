// Run with Playwright. What the table sounds like: nothing before the first tap, cards as they are dealt, chips for a bet,
// a knock for a check, the bets pulled in and the flop; silence once the switch in the menu is off.
import assert from 'node:assert/strict';
import open, {launch, settle} from './support/app.js';

/** how long each recipe's sound is, in ms: tells them apart */
const [CARD, KNOCK, CHIP] = [130, 320, 90];

const browser = await launch();
try {
  const errors = [];
  const p = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true});
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => {
    globalThis.heard = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      globalThis.heard.push(Math.round(this.buffer.duration * 1000));
      return start.apply(this, args);
    };
  });
  await open(p);
  const heard = () => p.evaluate(() => globalThis.heard);
  const forget = () => p.evaluate(() => (globalThis.heard = []));
  /** waits until `count` sounds of a length have started */
  const hear = (ms, count) =>
    p.waitForFunction(([ms, count]) => globalThis.heard.filter((length) => length === ms).length >= count, [ms, count]);

  // you are the big blind heads-up: the other player has called, it is up to you
  const sitDown = (sound) =>
    p.evaluate((sound) => {
      Object.assign(T.settings, {players: 2, learning: 'off', sound});
      T.startNewGame(1);
      T.leaveTable();
      T.table.game = T.applyAction(T.dealHand({players: 2, button: 1}), {type: 'call'});
      T.openTable();
    }, sound);
  await sitDown(true);
  await settle(p);
  assert.deepEqual(await heard(), [], 'no sound before the first tap');

  await p.evaluate(() => T.leaveTable());
  await p.locator('#deal').click();
  await hear(CARD, 4);

  await p.evaluate(() => T.leaveTable());
  await sitDown(true);
  await settle(p);
  await forget();
  await p.evaluate(() => T.act({type: 'check'}));
  await hear(KNOCK, 1);
  await hear(CHIP, 2);
  await hear(CARD, 1);

  await p.evaluate(() => T.leaveTable());
  await sitDown(false);
  await settle(p);
  await forget();
  await p.evaluate(() => T.act({type: 'check'}));
  await p.waitForFunction(() => T.table.game.street === 'flop');
  await settle(p);
  assert.deepEqual(await heard(), [], 'the switch turns it off');

  assert.deepEqual(errors, []);
  console.log('Passed sound: silent until a tap, the deal, a check, the flop, off');
} finally {
  await browser.close();
}
