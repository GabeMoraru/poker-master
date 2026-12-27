// Bots play each other: how often each character enters, raises, bets and folds, and what it wins. Checks that the bots
// have the habits they are meant to and measures the TYPICAL numbers (src/model/reads.ts, preflop.ts) on Hard.
// node tools/simulate.mjs <players> <easy|medium|hard> <hands> [seed]
import {botAction, castCharacters} from '../src/model/bots.ts';
import {applyAction, newGame, nextHand} from '../src/model/game.ts';
import {noReads, updateReads} from '../src/model/reads.ts';
import {viewFor} from '../src/model/view.ts';

const [players, difficulty, hands, seed = '1'] = process.argv.slice(2);
const count = Number(players);
const characters = castCharacters(count, difficulty, Number(seed));
if (difficulty !== 'hard') characters[0] = characters[1]; // seat 0 is the player's: here a bot sits there too
let game = newGame(count, Number(seed));
let reads = noReads(count);
let slowest = 0;
for (let hand = 0; hand < Number(hands); hand++) {
  if (hand) game = nextHand(game);
  while (!game.result) {
    const began = performance.now();
    const action = botAction(viewFor(game, game.turn), characters[game.turn], difficulty, game.randomState);
    slowest = Math.max(slowest, performance.now() - began);
    game = applyAction(game, action);
  }
  reads = updateReads(reads, game);
}
const total = {};
reads.forEach((read, seat) => {
  const sum = (total[characters[seat]] ??= {seats: 0, net: 0});
  sum.seats++;
  sum.net += game.net[seat];
  for (const [key, value] of Object.entries(read)) if (key !== 'players') sum[key] = (sum[key] ?? 0) + value;
});
for (const [character, sum] of Object.entries(total))
  console.log(
    `${players} ${difficulty} ${character}: plays ${(sum.playedHands / sum.hands).toFixed(2)}, raises ${(sum.raisedHands / sum.hands).toFixed(2)}, bets ${(sum.bet / sum.couldBet).toFixed(2)} of ${sum.couldBet}, folds to a bet ${(sum.foldedToBet / sum.facedBet).toFixed(2)} of ${sum.facedBet}, ${(sum.net / sum.hands).toFixed(2)} a hand`,
  );
console.log(`slowest move ${Math.round(slowest)} ms`);
