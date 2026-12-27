// Run with Playwright, at real speed. The sheets' gestures: a flick on the header or a pull from the top closes.
import assert from 'node:assert/strict';
import open, {launch, setAnimationSpeed, settle} from './support/app.js';

const browser = await launch();
try {
  const errors = [];
  const p = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true});
  p.on('pageerror', (e) => errors.push(e.message));
  await open(p);
  await setAnimationSpeed(p, 1);

  // a sheet flicked down by its header closes
  const openSheet = async (name) => {
    await p.evaluate((name) => T.openSheet(name), name);
    await p.locator('#sheet').waitFor();
    await settle(p);
  };
  await openSheet('menu');
  const header = await p.locator('#sheet h2').boundingBox();
  await p.mouse.move(header.x + 8, header.y + 8);
  await p.mouse.down();
  for (let i = 1; i <= 6; i++) await p.mouse.move(header.x + 8, header.y + 8 + i * 40);
  await p.mouse.up();
  await p.waitForFunction(() => T.ui.sheet === null, null, {timeout: 3000});

  // pulled a little and let go it settles back, never lifting off the bottom edge
  await openSheet('menu');
  const again = await p.locator('#sheet h2').boundingBox();
  await p.mouse.move(again.x + 8, again.y + 8);
  await p.mouse.down();
  await p.mouse.move(again.x + 8, again.y + 90, {steps: 4});
  await p.waitForTimeout(200);
  await p.mouse.up();
  const lifted = await p.evaluate(async () => {
    let highest = Infinity;
    for (let frame = 0; frame < 30; frame++) {
      await new Promise(requestAnimationFrame);
      highest = Math.min(highest, document.getElementById('sheet').getBoundingClientRect().bottom);
    }
    return innerHeight - highest;
  });
  assert.ok(lifted < 0.5, `the sheet lifts off the edge by ${lifted}`);
  await p.locator('#closeSheet').click();
  await p.waitForFunction(() => T.ui.sheet === null);

  // a touch pull down on the content: mid-scroll it scrolls, from the top it closes the sheet
  const touch = await p.context().newCDPSession(p);
  const pullDown = async (x, y) => {
    const point = (dy) => [{x, y: y + dy}];
    await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: point(0)});
    for (let i = 1; i <= 6; i++)
      await touch.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: point(i * 40)});
    await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  };
  await openSheet('howTo');
  const content = await p.locator('#sheet .body').boundingBox();
  const at = [content.x + content.width / 2, content.y + 40];
  await p.locator('#sheet .body').evaluate((body) => (body.scrollTop = 300));
  assert.ok(await p.locator('#sheet .body').evaluate((body) => body.scrollTop > 100), 'the sheet scrolls');
  await pullDown(...at);
  await p.waitForTimeout(400);
  assert.equal(await p.evaluate(() => T.ui.sheet), 'howTo', 'a pull down mid-scroll scrolls, the sheet stays');
  await p.locator('#sheet .body').evaluate((body) => (body.scrollTop = 0));
  await pullDown(...at);
  await p.waitForFunction(() => T.ui.sheet === null, null, {timeout: 3000});

  assert.deepEqual(errors, []);
  console.log('Passed sheets: a flick, a small pull, a pull down on the content');
} finally {
  await browser.close();
}
