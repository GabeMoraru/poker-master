/* The flow of a hand: the bots act after a beat, streets and the showdown rest a moment, a hand ends with its tab. State
   changes go through `commit`, which saves the game and schedules whatever happens next. */
import {castCharacters} from '../model/characters.ts';
import {
  applyAction,
  gameOver,
  lastMoveOfStreet,
  newGame,
  nextHand,
  seatsWithChips,
  type Action,
  type GameState,
} from '../model/game.ts';
import {randomSeed} from '../model/random.ts';
import {noReads, updateReads} from '../model/reads.ts';
import {showdownOrder} from '../model/showdown.ts';
import {viewFor} from '../model/view.ts';
import {screenChangeMs} from '../lib/motion.ts';
import {save, STORAGE_KEYS} from '../lib/storage.ts';
import {coach, consultCoach} from './coach.svelte.ts';
import {BEAT_MS, boardDelay, pace, SKIP_SCALE, sweepDelay, thinkMs} from './pace.svelte.ts';
import {settings} from './settings.svelte.ts';
import {recordHand} from './stats.svelte.ts';
import {HUMAN, table, tableSnapshot, youAreIn, youWon} from './tableState.svelte.ts';
import {askBot} from './thinker.ts';

// ---- pacing: one pending beat at a time
let beat: ReturnType<typeof setTimeout> | undefined;
/** cards are in flight until then: no one acts before */
let cardsSettleAt = 0;
const wait = (ms: number, then: () => void) => {
  clearTimeout(beat);
  beat = setTimeout(then, ms * pace.scale * (table.skipping ? SKIP_SCALE : 1));
};
let settled: ReturnType<typeof setTimeout> | undefined;
function settleFor(ms: number) {
  cardsSettleAt = performance.now() + ms * pace.scale;
  table.settling = true;
  clearTimeout(settled);
  settled = setTimeout(() => (table.settling = false), ms * pace.scale);
}
/** what follows the move on the table when it ended a street or the hand: shown a beat later */
let upNext: GameState | null = null;

export function commit(game: GameState) {
  const previous = table.game;
  coach.advice = null;
  coach.failed = false;
  if (game.result && !previous?.result) {
    table.reads = updateReads(table.reads, game);
    recordHand(game.result.net[HUMAN]);
  }
  const lastMove = previous && lastMoveOfStreet(previous, game);
  if (lastMove) {
    table.game = lastMove;
    upNext = game;
  } else show(game);
  save(STORAGE_KEYS.game, {...tableSnapshot(), game});
  schedule();
}
function show(game: GameState) {
  const previous = table.game;
  upNext = null;
  table.game = game;
  if (previous?.handNumber !== game.handNumber || !previous) {
    table.tabShown = false;
    table.ended = false;
    table.viewingHands = false;
    table.skipping = false;
    table.moves = [];
    table.dealsSoFar++;
    table.dealtHere = true;
    table.boardBefore = 0;
    table.betsSwept = false;
    table.pot = 'middle';
    table.handsTurned = 0;
    settleFor(BEAT_MS.deal + screenChangeMs());
  } else {
    table.boardBefore = previous.board.length;
    table.betsSwept = previous.seats.some((seat) => seat.bet > 0);
    if (previous.street !== game.street) settleFor(BEAT_MS.street + sweepDelay());
  }
  // you skipped to the end: that plays in full
  if (game.result) table.skipping = false;
}
/** decides what happens next on its own, if anything, and when */
function schedule() {
  clearTimeout(beat);
  const game = table.game;
  if (!game || table.screen !== 'table') return;
  if (upNext) {
    const next = upNext;
    return wait(BEAT_MS.lastMove, () => {
      show(next);
      schedule();
    });
  }
  if (game.result) return settleHand(game);
  if (game.turn === HUMAN) return consultCoach(game);
  const settling = Math.max(0, (cardsSettleAt - performance.now()) / pace.scale);
  const asked = performance.now();
  const seat = game.turn!;
  const move = askBot(
    viewFor($state.snapshot(game) as GameState, seat),
    table.characters[seat],
    table.difficulty,
    game.randomState,
  ).catch((error: unknown): Action => {
    // a hand must never hang on a bot: it gives up its hand instead
    console.error('A bot could not decide', error);
    return game.toMatch > game.seats[seat].bet ? {type: 'fold'} : {type: 'check'};
  });
  void move.then((action) => {
    if (table.game !== game || table.screen !== 'table') return;
    const waited = (performance.now() - asked) / pace.scale;
    const think = settling + thinkMs(game, action, youAreIn());
    wait(Math.max(0, think - waited), () => table.game === game && playBotMove(game, action));
  });
}
/** the end of a hand, a beat at a time: at a showdown each player shows or mucks in turn, the pot goes to its winners,
    then the tab comes up (or waits while you look at every hand) */
function settleHand(game: GameState) {
  if (table.tabShown) return;
  if (table.pot === 'paid') {
    return wait(youWon() ? BEAT_MS.yourWin : BEAT_MS.paid, () => {
      if (settings.showHands) table.viewingHands = true;
      else table.tabShown = true;
    });
  }
  const paying = table.pot === 'paying';
  const runout =
    game.board.length > table.boardBefore ? boardDelay(game.board.length - 1) + BEAT_MS.river : sweepDelay();
  const {handsTurned} = table;
  const hands = showdownOrder(game).length;
  if (handsTurned < hands)
    return wait(handsTurned ? BEAT_MS.show : runout, () => {
      table.handsTurned++;
      settleHand(game);
    });
  const ending = hands ? BEAT_MS.show + BEAT_MS.showdown : runout + BEAT_MS.uncontested;
  wait(paying ? BEAT_MS.pay + (youWon() ? BEAT_MS.yourChips : 0) : ending, () => {
    table.pot = paying ? 'paid' : 'paying';
    settleHand(game);
  });
}
/** plays a bot's move, unless the table was left meanwhile */
function playBotMove(game: GameState, action: Action) {
  if (table.screen === 'table') commit(applyAction($state.snapshot(game) as GameState, action));
}

/** out of the hand: the rest of it plays in a moment */
export function skipToEnd() {
  table.skipping = true;
  schedule();
}

export function startNewGame(seed = randomSeed()) {
  table.screen = 'table';
  table.nudge = null;
  table.game = null;
  table.difficulty = settings.difficulty;
  table.reads = noReads(settings.players);
  table.characters = castCharacters(settings.players, settings.difficulty, seed);
  commit(newGame(settings.players, seed));
}
/** done looking at everyone's cards: on to the tab */
export const doneViewingHands = () => (table.tabShown = true);
/** after the tab: deal the next hand to those with chips, or end the game */
export function continueAfterHand() {
  if (!table.game?.result) return;
  if (gameOver(table.game)) {
    table.ended = true;
    return;
  }
  const stay = seatsWithChips(table.game);
  table.reads = stay.map((seat) => table.reads[seat]);
  table.characters = stay.map((seat) => table.characters[seat]);
  commit(nextHand($state.snapshot(table.game) as GameState));
}
export function openTable() {
  table.screen = 'table';
  table.dealtHere = false;
  table.boardBefore = table.game?.board.length ?? 0;
  table.betsSwept = false;
  settleFor(screenChangeMs());
  schedule();
}
export function leaveTable() {
  table.screen = 'home';
  table.nudge = null;
  clearTimeout(beat);
}
