// Bots play each other: how often each character enters, raises, bets and folds, and what it wins. Checks that the bots
// have the habits they are meant to and measures the TYPICAL numbers (src/model/reads.ts) on Hard.
// node tools/simulate.mjs <players> <easy|medium|hard> <hands> [seed]
import {botAction, castCharacters} from '../src/model/bots.ts';
import {applyAction, newGame, nextHand, potSize, STACK} from '../src/model/game.ts';
import {noReads, tendencyOf, updateReads} from '../src/model/reads.ts';
import {viewFor} from '../src/model/view.ts';

const [players, difficulty, hands, seed = '1'] = process.argv.slice(2);
const count = Number(players);
const characters = castCharacters(count, difficulty, Number(seed));
if (difficulty !== 'hard') characters[0] = characters[1]; // seat 0 is the player's: here a bot sits there too
let game = newGame(count, Number(seed));
let reads = noReads(count);
let slowest = 0;
let [flops, sawFlop, limped, raisedPots, reraised, shown, allIn] = [0, 0, 0, 0, 0, 0, 0];
const pots = [];
for (let hand = 0; hand < Number(hands); hand++) {
  if (hand) {
    // everyone starts at least at the buy-in, so all of them stay in and every number is at the same depth
    for (const seat of game.seats) seat.stack = Math.max(STACK, seat.stack);
    game = nextHand(game);
  }
  while (!game.result) {
    const began = performance.now();
    const action = botAction(viewFor(game, game.turn), characters[game.turn], difficulty, game.randomState);
    slowest = Math.max(slowest, performance.now() - began);
    game = applyAction(game, action);
  }
  reads = updateReads(reads, game);
  const preflop = game.log.filter((a) => a.street === 'preflop');
  const raises = preflop.filter((a) => a.type === 'raise').length;
  if (raises) raisedPots++;
  if (raises > 1) reraised++;
  const firstRaise = preflop.findIndex((a) => a.type === 'raise');
  if (preflop.slice(0, raises ? firstRaise : undefined).some((a) => a.type === 'call')) limped++;
  if (game.board.length >= 3) {
    flops++;
    sawFlop += count - preflop.filter((a) => a.type === 'fold').length;
  }
  if (game.result.showdown) shown++;
  if (game.seats.some((seat) => !seat.folded && seat.stack === 0)) allIn++;
  pots.push(potSize(game));
}
const total = {};
reads.forEach((read, seat) => {
  const sum = (total[characters[seat]] ??= {seats: 0, net: 0});
  sum.seats++;
  sum.net += game.net[seat];
  for (const [key, value] of Object.entries(read)) sum[key] = (sum[key] ?? 0) + value;
});
for (const [character, sum] of Object.entries(total))
  console.log(
    `${players} ${difficulty} ${character}: plays ${(sum.playedHands / sum.hands).toFixed(2)}, raises ${(sum.raisedHands / sum.hands).toFixed(2)}, bets ${(sum.bet / sum.couldBet).toFixed(2)} of ${sum.couldBet}, folds to a bet ${(sum.foldedToBet / sum.facedBet).toFixed(2)} of ${sum.facedBet}, ${(sum.net / sum.hands).toFixed(2)} a hand`,
  );
const all = Object.values(total);
const rate = (key) => (all.reduce((sum, t) => sum + t[key], 0) / (hands * count)).toFixed(2);
const of = (n) => (n / hands).toFixed(2);
console.log(
  `table: plays ${rate('playedHands')}, raises ${rate('raisedHands')}; of hands ${of(limped)} limped, ${of(raisedPots)} raised, ${of(reraised)} re-raised, ${of(flops)} see a flop with ${(sawFlop / flops).toFixed(1)} players, ${of(shown)} shown down`,
);
pots.sort((a, b) => a - b);
console.log(
  `pots: half under $${pots[pots.length >> 1]}, one in ten over $${pots[Math.floor(pots.length * 0.9)]}; all in ${of(allIn)} of hands; biggest stack $${Math.max(...game.seats.map((seat) => seat.stack))}`,
);
reads.forEach((read, seat) => console.log(`coach on ${characters[seat]}: ${tendencyOf(read)?.habit ?? 'nothing yet'}`));
console.log(`slowest move ${Math.round(slowest)} ms`);
