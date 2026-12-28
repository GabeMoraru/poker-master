// The rules engine, what a seat may know, and what must hold for any advice, in Node.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {advise, closeCall, sameAction, valueOf} from '../src/model/coach.ts';
import {botAction, castCharacters} from '../src/model/bots.ts';
import {idOf} from '../src/model/cards.ts';
import {explainMistake, ordered, outsChoices} from '../src/model/explain.ts';
import {nextChips, roundToChips} from '../src/model/chips.ts';
import {describeScore, evaluate, handType} from '../src/model/evaluate.ts';
import {
  applyAction,
  dealHand,
  gameOver,
  lastMoveOfStreet,
  legalActions,
  newGame,
  nextHand,
  potSize,
  seatsWithChips,
  STACK,
} from '../src/model/game.ts';
import {makeRandom} from '../src/model/random.ts';
import {noReads, tendencyOf, updateReads} from '../src/model/reads.ts';
import {showdownOrder} from '../src/model/showdown.ts';
import {viewFor} from '../src/model/view.ts';

const score = (cards) => evaluate(cards.split(' ').map(idOf));

test('hands rank and split as they should', () => {
  const best = [
    'AS KS QS JS TS 2D 3C',
    '5H 4H 3H 2H AH KD KC',
    '9S 9H 9D 9C 2S 3S 4S',
    'KS KH KD 2C 2S 3S 4S',
    'AS 9S 7S 4S 2S KD QC',
    'AS 2H 3D 4C 5S KD KC',
    '7S 7H 7D AC KS 3S 2D',
    'AS AH KD KC 2S 3S 4D',
    'AS AH KD QC 2S 3S 4D',
    'AS KH QD JC 9S 3S 2D',
  ].map(score);
  for (let i = 1; i < best.length; i++) assert.ok(best[i - 1] > best[i], `hand ${i}`);
  assert.equal(score('AS KD QC JH TS 2C 3C'), score('AD KS QH JC TH 2D 4C'), 'equal straights split');
  assert.equal(describeScore(score('AS AH KD KC 2S 3S 4D')), 'two pair, aces and kings');
  assert.deepEqual(best.slice(0, 3).map(handType), ['royal flush', 'straight flush', 'four of a kind']);
});

/** any legal move, wild sizes included */
function anyMove(state, random) {
  const legal = legalActions(state);
  const moves = [legal.canCheck ? {type: 'check'} : {type: 'call'}];
  if (legal.canFold && random() < 0.35) moves.push({type: 'fold'});
  if (legal.raise && random() < 0.5) {
    const {min, max} = legal.raise;
    moves.push({type: 'raise', to: random() < 0.15 ? max : Math.round(min + (max - min) * random() ** 4)});
  }
  return moves[Math.floor(random() * moves.length)];
}

test('random games keep every chip, at each table size', () => {
  const endings = new Set();
  for (const players of [2, 6, 9]) {
    const random = makeRandom(players);
    let game = newGame(players, players);
    for (let hand = 0; hand < 400; hand++) {
      const chips = potSize(game) + game.seats.reduce((sum, seat) => sum + seat.stack, 0);
      while (!game.result) {
        assert.equal(potSize(game) + game.seats.reduce((sum, seat) => sum + seat.stack, 0), chips);
        game = applyAction(game, anyMove(game, random));
      }
      assert.equal(
        game.result.net.reduce((a, b) => a + b, 0),
        0,
        'winnings add up to nothing',
      );
      assert.equal(
        game.net.reduce((a, b) => a + b, 0),
        STACK * (players - game.players),
        'those still in have won what those out lost',
      );
      if (gameOver(game)) {
        endings.add(gameOver(game));
        game = newGame(players, players * 1000 + hand);
        continue;
      }
      const stay = seatsWithChips(game);
      const [left, chairs] = [stay.map((seat) => game.seats[seat].stack), stay.map((seat) => game.chairs[seat])];
      game = nextHand(game);
      assert.deepEqual(
        // blinds that put everyone all in end the hand at once
        game.seats.map((seat, i) => (game.result ? seat.stack - game.result.net[i] : seat.stack + seat.bet)),
        left,
        'chips carry over, and nobody gets more',
      );
      assert.deepEqual(game.chairs, chairs, 'everyone keeps their place at the table');
    }
  }
  assert.deepEqual([...endings].sort(), ['lost', 'won']);
});

test('a player without chips is out, and the big blind moves on to the next one who has some', () => {
  /** the hand after one where these seats end up with these chips */
  const after = (button, stacks) => {
    let game = dealHand({players: stacks.length, button, chairs: stacks.map((_, seat) => seat + 1)});
    while (!game.result) game = applyAction(game, legalActions(game).canCheck ? {type: 'check'} : {type: 'fold'});
    game.seats.forEach((seat, index) => (seat.stack = stacks[index]));
    return gameOver(game) ?? nextHand(game);
  };
  const seats = ({button, chairs, seats}) => ({
    button: chairs[button],
    blinds: [1, 2].map((blind) => chairs[seats.findIndex((seat) => seat.bet === blind)]),
  });
  // button on 1, blinds from 2 and 3
  assert.deepEqual(seats(after(0, [50, 50, 50, 50])), {button: 2, blinds: [3, 4]});
  assert.deepEqual(seats(after(0, [50, 50, 50, 0])), {button: 2, blinds: [3, 1]}, 'the next big blind is out');
  assert.deepEqual(seats(after(0, [50, 0, 50, 50])), {button: 1, blinds: [3, 4]}, 'the next button is out');
  assert.deepEqual(seats(after(0, [50, 0, 50, 0])), {button: 3, blinds: [3, 1]}, 'two left: the button posts small');
  assert.equal(after(0, [50, 0, 0, 0]), 'won');
  assert.equal(after(0, [0, 50, 50, 50]), 'lost');
});

test('nothing is asked for beyond what the last opponent can put in', () => {
  const game = dealHand({players: 2, button: 0, stacks: [50, 1]});
  assert.ok(game.result, 'the big blind is all in for $1, and the small blind has matched it');
  assert.throws(() => nextHand({...game, seats: game.seats.map((seat, i) => ({...seat, stack: i ? 0 : 51}))}));
});

test('illegal moves throw', () => {
  const game = newGame(6, 1);
  assert.throws(() => applyAction(game, {type: 'check'}));
  assert.throws(() => applyAction(game, {type: 'raise', to: 3}));
  assert.throws(() => applyAction(game, {type: 'raise', to: 201}));
});

test('hidden cards never reach a view, and never change advice', () => {
  const play = (theirs, turnAndRiver) => {
    let game = dealHand({
      players: 2,
      button: 0,
      holes: {0: ['AS', 'JD'], 1: theirs},
      board: ['KH', '9D', '4C', ...turnAndRiver],
    });
    for (const move of [{type: 'raise', to: 5}, {type: 'call'}, {type: 'check'}]) game = applyAction(game, move);
    return viewFor(game, 0);
  };
  const [a, b] = [play(['KD', 'KC'], ['2S', '3S']), play(['7D', '2C'], ['AH', 'AC'])];
  assert.deepEqual(a, b);
  assert.ok(!JSON.stringify(a).includes('KC'));
  assert.deepEqual(advise(a), advise(b));
});

test('advice is legal, ranked and whole on every street, at each table size', () => {
  for (const players of [2, 6, 9]) {
    const random = makeRandom(40 + players);
    let game = newGame(players, 11 * players);
    for (let checked = 0; checked < 14;) {
      if (game.result) {
        game = gameOver(game) ? newGame(players, 11 * players + checked + 1) : nextHand(game);
        continue;
      }
      // the coach is slow after the flop: look at some decisions only
      if (random() < 0.4) {
        checked++;
        const view = viewFor(game, game.turn);
        const advice = advise(view, noReads(game.players));
        for (const {action, expectedValue, frequency} of advice.options) {
          assert.doesNotThrow(() => applyAction(game, action));
          assert.ok(Number.isFinite(expectedValue) && frequency >= 0 && frequency <= 1);
        }
        assert.ok(sameAction(advice.best, advice.options[0].action));
        assert.ok(advice.options.every((option) => option.expectedValue <= advice.options[0].expectedValue + 1e-6));
        assert.ok(
          advice.options.every((option) => option.frequency <= advice.options[0].frequency + 1e-6),
          'the pick is the move to play most often',
        );
        assert.ok(advice.why && advice.steps.length, 'words for it');
        for (const {choices, takeaway, clue} of advice.steps) {
          assert.doesNotMatch(
            `${takeaway.label} ${takeaway.value} ${JSON.stringify(clue)}`.replace(/undefined$/, ''),
            /NaN|undefined|null/,
          );
          if (!choices) continue;
          assert.ok(choices.labels.length > 1 && choices.labels[choices.right], 'an answer to pick');
          assert.equal(new Set(choices.labels).size, choices.labels.length, `the same answer twice: ${choices.labels}`);
        }
        for (const text of [advice.why, ...advice.details, ...advice.steps.map((step) => step.answer)])
          assert.doesNotMatch(text, /NaN|undefined|null|Infinity/, text);
        const drawn = [
          ...advice.pictures,
          ...advice.steps.flatMap(({clue, picture}) => [clue, picture].filter((p) => p?.kind)),
        ];
        for (const picture of drawn) {
          const shares = {
            win: () => [picture.equity, picture.needed ?? 0],
            bet: () => [picture.folds, picture.winsCalled ?? 0, picture.foldsNeeded],
            hands: () => [
              Object.values(picture.makeup).reduce((sum, share) => sum + share),
              ...Object.entries(picture.beaten).map(([group, share]) => share / (picture.makeup[group] || 1)),
            ],
            outs: () => (picture.cards.some((card) => [...view.hole, ...view.board].includes(card)) ? [NaN] : []),
            price: () => [picture.call / (picture.call + picture.pot)],
            board: () => [Math.abs(picture.edge), picture.even],
            range: () => picture.raise.map((raise, k) => raise + picture.stay[k]),
          }[picture.kind]();
          assert.ok(
            shares.every((share) => share >= 0 && share <= 1 + 1e-6),
            `${picture.kind}: ${shares}`,
          );
        }
        // the first picture is of the pick
        const [first] = advice.pictures;
        assert.equal(first.kind, view.street === 'preflop' ? 'range' : advice.best.type === 'raise' ? 'bet' : 'win');
        if (first.kind === 'bet') assert.ok(sameAction(first.action, advice.best));
        assert.equal(valueOf(advice, advice.best), advice.options[0].expectedValue);
      }
      game = applyAction(game, anyMove(game, random));
    }
  }
});

test('bots always have a legal move, and each opponent of a game keeps one character', () => {
  const characters = castCharacters(6, 'easy', 5);
  assert.deepEqual(characters, castCharacters(6, 'easy', 5));
  for (let hands = 0, game = newGame(6, 5); hands < 6; game = newGame(6, 6 + hands), hands++)
    while (!game.result)
      game = applyAction(game, botAction(viewFor(game, game.turn), characters[game.turn], 'easy', game.randomState));
});

test('a habit shows only once there is enough behind it', () => {
  let reads = noReads(2);
  const folds = {
    players: 2,
    log: [
      {seat: 0, street: 'flop', type: 'raise'},
      {seat: 1, street: 'flop', type: 'fold'},
    ],
  };
  reads = updateReads(reads, folds);
  assert.equal(tendencyOf(reads[1]), null);
  for (let i = 0; i < 12; i++) reads = updateReads(reads, folds);
  assert.ok(tendencyOf(reads[1]).folds > 1.25);
});

test('short all-ins reopen the betting once they add up to a full raise', () => {
  const [call, check] = [{type: 'call'}, {type: 'check'}];
  const to = (amount) => ({type: 'raise', to: amount});
  const after = (stacks, moves) =>
    legalActions([call, call, call, check, ...moves].reduce(applyAction, dealHand({players: 4, button: 3, stacks})));
  // the first seat bets 100; then all in for 150, a call, and back to it
  assert.equal(after([500, 152, 500, 500], [to(100), to(150), call, call]).raise, null);
  // ...all in for 150, then for 210: 110 more than its bet, a full raise
  assert.deepEqual(after([500, 152, 212, 500], [to(100), to(150), to(210), call]).raise, {min: 310, max: 498});
});

test('nobody can bet more than the others can call', () => {
  const start = dealHand({players: 2, button: 0, stacks: [600, 200]});
  assert.equal(legalActions(start).raise.max, 200);
  const allIn = applyAction(applyAction(start, {type: 'raise', to: 200}), {type: 'call'});
  assert.equal(allIn.board.length, 5, 'and that is all in');
});

test('a showdown runs in casino order, and beaten hands go to the muck', () => {
  const board = ['2S', '7D', '9C', 'JH', '3S'];
  const play = (options, moves) => showdownOrder(moves.reduce(applyAction, dealHand({board, ...options})));
  const [call, check] = [{type: 'call'}, {type: 'check'}];
  const holes = {0: ['KS', 'KH'], 1: ['QD', 'QC'], 2: ['AS', 'AH']};
  const preflop = [call, call, check];
  const checked = [check, check, check];
  // checked down: left of the button first, and only a better hand shows after that
  assert.deepEqual(play({players: 3, button: 0, holes}, [...preflop, ...checked, ...checked, ...checked]), [
    {seat: 1, shows: true},
    {seat: 2, shows: true},
    {seat: 0, shows: false},
  ]);
  // a river bet: the bettor first, wherever it sits
  assert.deepEqual(
    play({players: 3, button: 0, holes}, [
      ...preflop,
      ...checked,
      ...checked,
      check,
      {type: 'raise', to: 10},
      call,
      call,
    ]),
    [
      {seat: 2, shows: true},
      {seat: 0, shows: false},
      {seat: 1, shows: false},
    ],
  );
  // an equal hand shows, to take its half
  const tie = {0: ['AS', 'KH'], 1: ['AD', 'KC']};
  assert.ok(play({players: 2, button: 1, holes: tie}, [{type: 'raise', to: 200}, call]).every(({shows}) => shows));
  // a side pot is shown before the player who is only in the main pot
  assert.deepEqual(
    play({players: 3, button: 0, holes, stacks: [200, 50, 200]}, [{type: 'raise', to: 200}, call, call]),
    [
      {seat: 2, shows: true},
      {seat: 0, shows: false},
      {seat: 1, shows: false},
    ],
  );
});

test('the move that ends a street can be shown before it is swept away', () => {
  const before = applyAction(dealHand({players: 2, button: 1}), {type: 'raise', to: 6});
  const after = applyAction(before, {type: 'call'});
  assert.equal(after.street, 'flop');
  const shown = lastMoveOfStreet(before, after);
  assert.deepEqual(
    [shown.street, shown.turn, shown.board, shown.seats[0].bet, shown.seats[0].stack, potSize(shown)],
    ['preflop', null, [], 6, STACK - 6, 12],
  );
  assert.equal(lastMoveOfStreet(dealHand({players: 2, button: 1}), before), null, 'the street goes on');
  assert.equal(lastMoveOfStreet(before, applyAction(before, {type: 'fold'})), null, 'a fold puts nothing out');
});

test('raises are amounts players put out, as at a casino table', () => {
  assert.deepEqual(
    [4.4, 13, 17, 32, 104, 512].map((x) => roundToChips(x)),
    [4, 12, 15, 30, 100, 510],
  );
  assert.equal(roundToChips(17, 16), 20, 'never under the smallest legal raise');
  assert.equal(roundToChips(5, 201), 210);
  assert.deepEqual([nextChips(12, 1), nextChips(17, -1), nextChips(17, 1), nextChips(200, 1)], [15, 15, 20, 210]);
  const openings = (players, character, difficulty) =>
    Array.from({length: 60}, (_, seed) => {
      const game = dealHand({players, button: 0, randomState: seed});
      const action = botAction(viewFor(game, game.turn), character, difficulty, seed);
      return action.type === 'raise' ? [action.to] : [];
    }).flat();
  assert.deepEqual([...new Set(openings(6, 'balanced', 'hard'))], [10]);
  assert.deepEqual([...new Set(openings(2, 'balanced', 'hard'))], [5]);
  assert.deepEqual([...new Set(openings(6, 'wild', 'medium'))].sort(), [10, 15]);
});

test('before the flop a table plays like a live $1/$2 one: many limps and calls, few raises', () => {
  const done = {};
  let [flops, sawFlop, chances] = [0, 0, 0];
  for (let deal = 0; deal < 1500; deal++) {
    const characters = castCharacters(9, 'medium', deal);
    let game = newGame(9, deal);
    const [played, raised] = [new Set(), new Set()];
    while (!game.result && game.street === 'preflop') {
      const {turn} = game;
      const action = botAction(viewFor(game, turn), characters[turn], 'medium', game.randomState);
      if (action.type === 'call' || action.type === 'raise') played.add(turn);
      if (action.type === 'raise') raised.add(turn);
      game = applyAction(game, action);
    }
    characters.forEach((who, seat) => {
      const sum = (done[who] ??= {seats: 0, plays: 0, raises: 0});
      sum.seats++;
      sum.plays += played.has(seat);
      sum.raises += raised.has(seat);
    });
    chances += 9;
    const left = game.seats.filter((seat) => !seat.folded).length;
    if (left > 1) [flops, sawFlop] = [flops + 1, sawFlop + left];
  }
  const rate = (who, what) => done[who][what] / done[who].seats;
  const total = (what) => Object.values(done).reduce((sum, d) => sum + d[what], 0) / chances;
  const within = (value, low, high, of) => assert.ok(value > low && value < high, `${of}: ${value.toFixed(3)}`);
  within(total('plays'), 0.3, 0.42, 'hands played');
  within(total('raises'), 0.05, 0.1, 'hands raised');
  within(sawFlop / flops, 3, 4.5, 'players on the flop');
  within(rate('tight', 'plays'), 0.08, 0.2, 'a tight player');
  within(rate('caller', 'raises'), 0.01, 0.05, 'raises of a caller');
  assert.ok(rate('caller', 'plays') > 2.5 * rate('tight', 'plays'));
  assert.ok(rate('wild', 'raises') > 2 * rate('loose', 'raises'));
});

test('nobody folds aces before the flop', () => {
  for (const who of ['caller', 'tight', 'wild', 'loose']) {
    let game = dealHand({players: 6, button: 0, holes: {4: ['AS', 'AH']}});
    game = applyAction(game, {type: 'raise', to: 200});
    assert.equal(botAction(viewFor(game, 4), who, 'medium', 1).type, 'call', who);
  }
});

/** the coach heads-up on this flop, after a raise and a call before it; `moves` follow, and you act next */
const onBoard = (hole, board, moves = [], stacks = [200, 200]) => {
  let game = dealHand({players: 2, button: 1, stacks, holes: {0: hole}, board});
  for (const move of [{type: 'raise', to: 6}, {type: 'call'}, ...moves]) game = applyAction(game, move);
  assert.equal(game.turn, 0);
  return advise(viewFor(game, 0));
};
const wordsOf = (advice) => [advice.why, ...advice.details, ...advice.steps.map((step) => step.answer)].join(' ');

test('a draw comes with its real chance, and says when a higher flush can beat it', () => {
  const low = onBoard(['5H', '4H'], ['KH', '9H', '2C', '7S', 'TD']);
  const outs = low.pictures.find((picture) => picture.kind === 'outs');
  assert.equal(outs.cards.length, 9);
  assert.ok(Math.abs(outs.next - 9 / 47) < 1e-9);
  assert.ok(Math.abs(outs.byRiver - (1 - (38 * 37) / (47 * 46))) < 1e-9);
  assert.match(wordsOf(low), /higher flush/);
  assert.doesNotMatch(wordsOf(onBoard(['AH', '4H'], ['KH', '9H', '2C', '7S', 'TD'])), /higher flush/);
});

test('the highest missing card of the flush suit is pointed out, and only that one', () => {
  const river = ['KH', '9H', '2H', '7S', 'TD'];
  const checks = Array.from({length: 4}, () => ({type: 'check'}));
  assert.match(wordsOf(onBoard(['AH', '4C'], river, checks)), /your ace rules out the best flush/i);
  assert.match(
    wordsOf(onBoard(['QH', '4C'], ['AH', ...river.slice(0, 2), '7S', 'TD'], checks)),
    /your queen rules out the best flush/i,
  );
  for (const hole of [
    ['QH', '4C'],
    ['AS', '4C'],
    ['AH', '4H'],
  ])
    assert.doesNotMatch(wordsOf(onBoard(hole, river, checks)), /rules out/, hole);
});

test('equal sizes are called equal', () => {
  for (const [hole, board] of [
    [
      ['2H', '4S'],
      ['KH', '7S', 'QC', '9H', '5H'],
    ],
    [
      ['6H', '5D'],
      ['7H', '8S', 'TH', '5C', 'QD'],
    ],
    [
      ['2S', '6S'],
      ['TS', '3H', '3S', 'AS', '3C'],
    ],
  ]) {
    const advice = onBoard(hole, board);
    const [best, ...others] = advice.options;
    const equal = others.filter((option) => option.expectedValue >= best.expectedValue - closeCall(12));
    const sizes = best.action.type === 'raise' && equal.some((option) => option.action.type === 'raise');
    assert.equal(/size matters little/.test(wordsOf(advice)), sizes);
  }
});

test('one pair with a lot left to play for gets a warning', () => {
  const flop = ['KH', '9D', '2C', '7S', 'TD'];
  assert.match(wordsOf(onBoard(['KS', 'QS'], flop)), /risk on one pair/);
  assert.doesNotMatch(wordsOf(onBoard(['KS', 'QS'], flop, [], [60, 60])), /risk on one pair/);
  assert.doesNotMatch(wordsOf(onBoard(['9S', '9C'], flop)), /risk on one pair/);
});

test('a small pair hears what its call must bring back', () => {
  const facing = (hole, to) => {
    const game = applyAction(dealHand({players: 2, button: 1, holes: {0: hole}}), {type: 'raise', to});
    return wordsOf(advise(viewFor(game, 0)));
  };
  assert.match(facing(['3S', '3C'], 12), /To pay by itself, a set must win about \$85/);
  assert.doesNotMatch(facing(['AS', 'AC'], 12), /pay by itself/);
});

test("a hint's right answer stands in every place about as often", () => {
  const places = [0, 0, 0];
  for (let seed = 1; seed <= 600; seed++) {
    const view = viewFor(newGame(6, seed), 0);
    for (const outs of [9, 12, 15]) {
      const {labels, right} = outsChoices(outs, view);
      places[right]++;
      assert.equal(labels[right], String(outs));
    }
    for (let outs = 1; outs <= 21; outs++) {
      const numbers = outsChoices(outs, view).labels.map(Number);
      assert.ok(numbers[0] >= 1 && numbers[0] < numbers[1] && numbers[1] < numbers[2], `${numbers}`);
    }
    const {labels, right} = ordered(['a', 'b', 'c'], seed % 3, view, 1);
    assert.equal(labels[right], 'abc'[seed % 3]);
  }
  assert.ok(
    places.every((count) => count > 520 && count < 680),
    `${places}`,
  );
});

test('"Sure?" blames the size where another one is played, and the move where it is not', () => {
  const option = (action, frequency) => ({action, frequency, allIn: false, expectedValue: 0});
  const [check, bet, shove] = [{type: 'check'}, {type: 'raise', to: 8}, {type: 'raise', to: 194}];
  const mixed = {options: [option(check, 0.6), option(bet, 0.4), option(shove, 0)]};
  assert.match(explainMistake(shove, mixed), /Too big/);
  assert.match(explainMistake({type: 'raise', to: 2}, mixed), /Too small/);
  assert.match(explainMistake(shove, {options: [option(check, 1), option(bet, 0)]}), /This is .*rarely right/);
});
