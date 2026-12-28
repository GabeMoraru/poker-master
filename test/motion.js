// Run with Playwright, at real speed. What moves on the table, and that it tells the truth: a new hand's cards fly out
// and the dealer button slides on; back at a hand in progress nothing flies; the move that ends a street stays to be
// seen; an all-in board comes street by street; the pot goes to whoever won it, and counts only once it is there. With
// reduced motion all of it only fades.
import assert from 'node:assert/strict';
import open, {launch, setAnimationSpeed, settle} from './support/app.js';

const HANDS = {0: ['AS', 'AH'], 1: ['KD', 'KC']};
const BOARD = ['2S', '7D', '9C', 'JH', '3S'];

/** sits down at a hand played up to `moves` */
async function sitDown(p, {holes = HANDS, moves = [], players = 2, button = 1} = {}) {
  await p.evaluate(
    ({holes, board, moves, players, button}) => {
      Object.assign(T.settings, {learning: 'off', players});
      T.startNewGame(1);
      T.leaveTable();
      let game = T.dealHand({players, button, holes, board});
      for (const move of moves) game = T.applyAction(game, move);
      T.table.game = game;
      T.openTable();
    },
    {holes, board: BOARD, moves, players, button},
  );
  await settle(p);
}
/** makes your move and notes, frame by frame, what is on the table until the tab is up */
const playToTheEnd = (p, action) =>
  p.evaluate(async (action) => {
    const center = (el) => {
      const box = el?.getBoundingClientRect();
      return box && {x: box.left + box.width / 2, y: box.top + box.height / 2};
    };
    const all = (selector) => [...document.querySelectorAll(selector)];
    const frames = [];
    const start = performance.now();
    T.act(action);
    while (!T.table.tabShown && performance.now() - start < 12000) {
      await new Promise(requestAnimationFrame);
      frames.push({
        ms: performance.now() - start,
        bets: all('.chip[data-bet]').map((el) => el.dataset.bet),
        boardSeen: all('.boardCard').filter((el) => getComputedStyle(el).opacity > 0.5).length,
        pot: document.querySelector('#pot')?.textContent.trim(),
        won: all('.chip.won').map((el) => ({at: center(el), seat: el.closest('.seat').dataset.seat})),
        hand: document.querySelector('#handName:not([inert])')?.textContent,
        stack: document.querySelector('.you .stack').textContent,
        lit: all('.seat.winner').map((el) => el.dataset.seat),
        tossed: all('.flyingChip').filter((el) => getComputedStyle(el).opacity > 0.5).length,
        glow: all('.glow').length,
        winningCards: all('[data-won]').map((el) => el.dataset.card),
        winnings: document.querySelector('#winnings b').textContent,
        shown: all('.cards.shown').map((el) => el.closest('.seat').dataset.seat),
        mucked: all('.chip.said')
          .filter((el) => el.textContent === 'Muck')
          .map((el) => el.closest('.seat').dataset.seat),
      });
    }
    return {
      frames,
      pot: T.table.pot,
      plates: Object.fromEntries(all('.seat').map((el) => [el.dataset.seat, center(el)])),
      middle: center(document.querySelector('.pot')),
    };
  }, action);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const browser = await launch();
try {
  const errors = [];
  const newPage = async (options) => {
    const p = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true, ...options});
    p.on('pageerror', (e) => errors.push(e.message));
    await open(p);
    await setAnimationSpeed(p, 1);
    return p;
  };
  const p = await newPage();

  // a first hand: every card flies out, yours too
  await p.evaluate(() => Object.assign(T.settings, {players: 6, learning: 'off'}));
  const cardsFlying = () =>
    [...document.querySelectorAll('.seat .card, .holeCard')].filter((el) => el.getAnimations().length).length;
  await p.locator('#deal').click();
  await p.waitForSelector('.holeCard');
  assert.equal(await p.evaluate(cardsFlying), 12, 'a new game deals out all twelve cards');

  // the next hand: the button slides on, the same one
  await settle(p);
  const slide = await p.evaluate(async () => {
    const dealer = document.querySelector('.dealer');
    T.table.game.result = {pots: [], net: Array(6).fill(0), showdown: false};
    const from = dealer.getBoundingClientRect();
    T.continueAfterHand();
    const along = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    // the first frame it has moved in, however late a busy machine draws it
    let mid = from;
    for (let frame = 0; frame < 300 && along(from, mid) < 1; frame++) {
      await new Promise(requestAnimationFrame);
      mid = dealer.getBoundingClientRect();
    }
    await Promise.all(dealer.getAnimations().map((a) => a.finished));
    const to = dealer.getBoundingClientRect();
    return {same: dealer.isConnected, fromMid: along(from, mid), midTo: along(mid, to), whole: along(from, to)};
  });
  assert.ok(
    slide.same && slide.whole > 30 && slide.fromMid > 1 && slide.midTo > 1,
    'the dealer button slides to the next seat: ' + JSON.stringify(slide),
  );

  // (and the old hand's cards leave from where they lay, the new ones coming out in the same spots)
  await settle(p);
  const spots = await p.evaluate(async () => {
    const lefts = () => [...document.querySelectorAll('.holeCard')].map((el) => el.offsetLeft);
    const before = lefts();
    T.table.game.result = {pots: [], net: Array(6).fill(0), showdown: false};
    T.continueAfterHand();
    await new Promise(requestAnimationFrame);
    return {before, during: lefts()};
  });
  assert.deepEqual(spots.during, [...spots.before, ...spots.before], 'your old cards do not jump aside');
  await settle(p);

  // back at a hand in progress: the cards slide in with the table, in place
  await sitDown(p, {moves: [{type: 'call'}]});
  await p.evaluate(() => T.leaveTable());
  await p.locator('#resume').click();
  await p.waitForSelector('.holeCard');
  assert.equal(
    await p.evaluate(() => document.querySelector('.table').getAnimations({subtree: true}).length),
    0,
    'back at the table nothing flies',
  );
  await settle(p);

  // your call ends the betting, all in: it is seen, then the board street by street, then the pot goes to you
  await sitDown(p, {moves: [{type: 'raise', to: 200}]});
  const {frames, plates, middle, pot} = await playToTheEnd(p, {type: 'call'});
  assert.equal(pot, 'paid', 'the hand settled');
  assert.ok(
    frames.some((f) => f.bets.length === 2 && f.bets.every((bet) => bet === '200') && !f.boardSeen),
    'the call that ends the street is seen on the table',
  );
  const seenAt = (count) => frames.find((f) => f.boardSeen >= count)?.ms;
  assert.ok(
    seenAt(4) - seenAt(3) > 400 && seenAt(5) - seenAt(4) > 400,
    `an all-in board comes street by street: ${[3, 4, 5].map(seenAt)}`,
  );
  const paying = frames.filter((f) => f.won.length);
  assert.ok(paying[0].ms > seenAt(5), 'the pot waits for the river');
  const [shownAt, muckedAt] = ['shown', 'mucked'].map((what) => frames.find((f) => f[what].length)?.ms);
  assert.equal(shownAt, undefined, 'a hand you already beat is never shown');
  assert.ok(muckedAt > seenAt(5) && muckedAt < paying[0].ms, `it is mucked after the river: ${muckedAt}`);
  assert.deepEqual([...new Set(paying.flatMap((f) => f.won.map((won) => won.seat)))], ['0'], 'aces win it');
  const [first, last] = [paying[0].won[0].at, paying.at(-1).won[0].at];
  assert.ok(distance(first, middle) < distance(first, plates[0]), 'the pot leaves from the middle');
  assert.ok(distance(last, plates[0]) < 70, 'and lands on the winner');
  for (const f of frames) {
    const paid = f.lit.length > 0;
    assert.equal(f.winnings, paid ? '+$200' : '$0', 'your winnings wait for the pot');
    assert.equal(f.glow > 0, paid, 'the glow comes with the pot');
    if (f.boardSeen) assert.equal(f.stack, paid ? '$400' : 'All in', 'so do your chips');
  }
  assert.ok(
    frames.some((f) => f.pot === 'Pot $400'),
    'the pot shows what is in it',
  );

  assert.ok(Math.max(...frames.map((f) => f.tossed)) > 2, 'the chips you won are tossed onto your stack');
  assert.deepEqual(
    frames.at(-1).winningCards.toSorted(),
    ['7D', '9C', 'AH', 'AS', 'JH'].toSorted(),
    'the five cards you won with light up',
  );

  // your hand is named as each street lands, never before
  await sitDown(p, {holes: {0: ['JS', '3H'], 1: ['KD', 'KC']}, moves: [{type: 'raise', to: 200}]});
  const named = (await playToTheEnd(p, {type: 'call'})).frames;
  for (const [hand, cards] of Object.entries({'High card': 3, Pair: 4, 'Two pair': 5}))
    assert.equal(named.find((f) => f.hand === hand)?.boardSeen, cards, `${hand} shows with card ${cards}`);
  assert.equal(named.at(-1).hand, 'Two pair', 'and stays to the end');

  // a split pot goes both ways, and nothing is won
  await sitDown(p, {
    holes: {0: ['AS', 'KH'], 1: ['AD', 'KC']},
    moves: [{type: 'raise', to: 200}],
  });
  const split = await playToTheEnd(p, {type: 'call'});
  assert.deepEqual(split.frames.at(-1).lit, ['0', '1'], 'a split pot goes to both');
  assert.equal(split.frames.at(-1).glow + split.frames.at(-1).winningCards.length, 0, 'a split is no win');
  assert.deepEqual(split.frames.at(-1).shown, ['1'], 'an equal hand is shown');

  await p.close();

  // reduced motion: the same hand, and leaving the table, only fade
  const still = await newPage({reducedMotion: 'reduce'});
  await still.evaluate(() => {
    globalThis.moved = new Set();
    const ALLOWED = /^(opacity|color|backgroundColor|boxShadow|textShadow|outlineColor|borderColor)$/;
    const look = () => {
      for (const animation of document.getAnimations()) {
        const {effect} = animation;
        const properties = effect
          .getKeyframes()
          .flatMap((frame) => Object.keys(frame))
          .filter((key) => !['offset', 'computedOffset', 'easing', 'composite'].includes(key));
        for (const property of properties)
          if (!ALLOWED.test(property)) globalThis.moved.add(`${effect.target?.className}: ${property}`);
      }
      requestAnimationFrame(look);
    };
    look();
  });
  await sitDown(still, {moves: [{type: 'raise', to: 200}]});
  await playToTheEnd(still, {type: 'call'});
  await still.locator('#nextHand').click();
  await still.waitForTimeout(500);
  const screens = await still.evaluate(async () => {
    T.table.tabShown = false;
    T.settings.learning = 'optimal';
    T.leaveTable();
    await new Promise(requestAnimationFrame);
    return [...document.querySelectorAll('.table, .home')].map((el) => el.className.split(' ')[0]);
  });
  assert.deepEqual(screens, ['home'], 'the table is gone as soon as you leave it');
  assert.deepEqual(await still.evaluate(() => [...globalThis.moved]), [], 'with reduced motion nothing moves');

  assert.deepEqual(errors, []);
  console.log(
    'Passed motion: deal, dealer button, resume, last move, runout, hand name, pot, split pot, reduced motion',
  );
} finally {
  await browser.close();
}
