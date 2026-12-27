/* The game in progress and its pacing: the bots act after a beat, streets and the showdown rest a moment, a hand ends
   with its tab. State changes go through `commit`, which saves the game and schedules whatever happens next.
   Components read `table` and `coach` and call the actions. */
import {explainCost} from '../model/explain.ts';
import type {Advice} from '../model/advice.ts';
import {castCharacters, type Character, type Difficulty} from '../model/bots.ts';
import {closeCall, sameAction, valueOf} from '../model/coach.ts';
import {applyAction, newGame, nextHand, potSize, type Action, type GameState, type Street} from '../model/game.ts';
import {randomSeed} from '../model/random.ts';
import {noReads, updateReads, type Reads} from '../model/reads.ts';
import {viewFor} from '../model/view.ts';
import {screenChangeMs} from '../lib/motion.ts';
import {loadSaved, save, STORAGE_KEYS} from '../lib/storage.ts';
import {settings} from './settings.svelte.ts';
import {recordDecision, recordHand} from './stats.svelte.ts';
import {askBot, askCoach} from './thinker.ts';

export const HUMAN = 0;
export type Screen = 'home' | 'table';
/** the regulars, by seat; seat 0 is you */
export const SEAT_NAMES = ['You', 'Dale', 'Marge', 'Lou', 'Rita', 'Hank', 'Bev', 'Gus', 'Peg'] as const;

/** Milliseconds for each automatic beat at normal pace. Tests shrink them through `pace.scale` (window.T.pace). */
export const BEAT_MS = {
  /** a bot's move, from the one before it */
  bot: 620,
  /** ...once you are out of the hand */
  botAfterYouFold: 260,
  /** the cards flying out at the start of a hand */
  deal: 1100,
  /** new cards on the board, before anyone acts */
  street: 900,
  /** cards turned over at the end, before the tab */
  showdown: 1500,
  /** everyone else folded, before the tab */
  uncontested: 600,
} as const;
/** beats left once you ask to skip to the end of a hand you folded */
const SKIP_SCALE = 0.08;
export const pace = $state({scale: 1});

/** a move the coach thinks costs this share of the pot (and dollars) or more gets a "Sure?" in Hints mode */
const NUDGE_POT_SHARE = 0.08;
const NUDGE_DOLLARS = 1;
/** dollars from which a move counts as costly in this pot */
export const costlyFrom = (pot: number) => Math.max(NUDGE_DOLLARS, NUDGE_POT_SHARE * pot);

/** one of your moves this hand, for the tab */
export interface ReviewedMove {
  street: Street;
  yours: Action;
  coach: Action;
  /** dollars it gave up on average */
  cost: number;
  good: boolean;
  /** a bet was already out, and the most you could put in: how the moves are worded */
  facingBet: boolean;
  most: number;
}
export interface Nudge {
  action: Action;
  /** dollars */
  cost: number;
  reason: string;
}
interface SavedTable {
  game: GameState;
  reads: Reads;
  characters: Character[];
  difficulty: Difficulty;
  moves: ReviewedMove[];
}

export const table = $state({
  screen: 'home' as Screen,
  game: null as GameState | null,
  reads: [] as Reads,
  characters: [] as Character[],
  difficulty: 'medium' as Difficulty,
  /** the finished hand's tab is up */
  tabShown: false,
  skipping: false,
  nudge: null as Nudge | null,
  moves: [] as ReviewedMove[],
  /** counts every deal: keys the deal animation */
  dealsSoFar: 0,
});

/** the coach on your decision; `advice` is null while it thinks */
export const coach = $state({
  advice: null as Advice | null,
  thinking: false,
  failed: false,
  /** weighing a size of yours it had not considered; your moves wait */
  judging: false,
});

export const tableSnapshot = (): SavedTable =>
  $state.snapshot({
    game: table.game!,
    reads: table.reads,
    characters: table.characters,
    difficulty: table.difficulty,
    moves: table.moves,
  }) as SavedTable;

function restore() {
  const saved = loadSaved<SavedTable>(STORAGE_KEYS.game);
  if (!saved?.game?.seats || saved.reads?.length !== saved.game.players || !saved.characters) return;
  Object.assign(table, saved);
  table.tabShown = !!saved.game.result;
}
restore();

export const hasGameInProgress = () => !!table.game;
export const yourTurn = () => table.game?.turn === HUMAN;
export const youAreIn = () => !!table.game && !table.game.seats[HUMAN].folded;

// ---- pacing: one pending beat at a time
let beat: ReturnType<typeof setTimeout> | undefined;
/** cards are in flight until then: no one acts before */
let cardsSettleAt = 0;
const wait = (ms: number, then: () => void) => {
  clearTimeout(beat);
  beat = setTimeout(then, ms * pace.scale * (table.skipping ? SKIP_SCALE : 1));
};
const settleFor = (ms: number) => (cardsSettleAt = performance.now() + ms * pace.scale);

function commit(game: GameState) {
  const previous = table.game;
  table.game = game;
  coach.advice = null;
  coach.failed = false;
  if (previous?.handNumber !== game.handNumber || !previous) {
    table.tabShown = false;
    table.skipping = false;
    table.moves = [];
    table.dealsSoFar++;
    settleFor(BEAT_MS.deal + screenChangeMs());
  } else if (previous.street !== game.street) settleFor(BEAT_MS.street);
  if (game.result && !previous?.result) {
    table.reads = updateReads(table.reads, game);
    recordHand(game.result.net[HUMAN]);
  }
  save(STORAGE_KEYS.game, tableSnapshot());
  schedule();
}

/** decides what happens next on its own, if anything, and when */
function schedule() {
  clearTimeout(beat);
  const game = table.game;
  if (!game || table.screen !== 'table') return;
  if (game.result) {
    if (!table.tabShown)
      wait(game.result.showdown ? BEAT_MS.showdown : BEAT_MS.uncontested, () => (table.tabShown = true));
    return;
  }
  if (game.turn === HUMAN) return consultCoach(game);
  const settling = Math.max(0, (cardsSettleAt - performance.now()) / pace.scale);
  const think = youAreIn() ? BEAT_MS.bot : BEAT_MS.botAfterYouFold;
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
  wait(settling + think, () => void move.then((action) => table.game === game && playBotMove(game, action)));
}
/** plays a bot's move, unless the table was left meanwhile */
function playBotMove(game: GameState, action: Action) {
  if (table.screen === 'table') commit(applyAction($state.snapshot(game) as GameState, action));
}

function consultCoach(game: GameState) {
  if (coach.advice || coach.thinking) return;
  coach.thinking = true;
  coach.failed = false;
  askCoach(viewFor($state.snapshot(game) as GameState, HUMAN), $state.snapshot(table.reads) as Reads)
    .then((advice) => {
      if (table.game === game) coach.advice = advice;
    })
    .catch((error: unknown) => {
      console.error('The coach could not decide', error);
      if (table.game === game) coach.failed = true;
    })
    .finally(() => {
      coach.thinking = false;
      // the hand moved on while it thought
      if (table.game && table.game !== game && yourTurn() && !coach.advice) consultCoach(table.game);
    });
}

/** Your move. In Hints mode a move the coach thinks is costly asks first (`confirmed` plays it anyway). A move made
    before the coach has finished thinking is played unjudged. */
export function act(action: Action, {confirmed = false} = {}): void {
  const game = table.game;
  if (!game || !yourTurn()) throw new Error('act: it is not your turn');
  if (coach.judging) return;
  const {advice} = coach;
  if (!advice) return play(game, action);
  if (confirmed && table.nudge) return play(game, action, table.nudge.cost);
  const judge = (weighed: Advice) => {
    const value = valueOf(weighed, action);
    const cost = value === null ? 0 : Math.max(0, weighed.options[0].expectedValue - value);
    if (settings.learning === 'hints' && !confirmed && cost >= costlyFrom(potSize(game)))
      table.nudge = {action, cost, reason: explainCost(viewFor(game, HUMAN), action, advice, cost)};
    else play(game, action, cost);
  };
  if (settings.learning !== 'hints' || !isNewSize(advice, action, game)) return judge(advice);
  // a size of your own it had not weighed: it does so before it says anything
  coach.judging = true;
  askCoach(viewFor($state.snapshot(game) as GameState, HUMAN), $state.snapshot(table.reads) as Reads, sizeOf(action))
    .catch((error: unknown) => {
      console.error('The coach could not weigh that size', error);
      return advice;
    })
    .then((weighed) => {
      coach.judging = false;
      if (table.game === game && table.screen === 'table') judge(weighed);
    });
}
const sizeOf = (action: Action) => (action.type === 'raise' ? action.to : 0);
/** a bet after the flop well off every size the coach weighed */
const isNewSize = (advice: Advice, action: Action, game: GameState) =>
  action.type === 'raise' &&
  game.street !== 'preflop' &&
  !advice.options.some((option) => Math.abs(sizeOf(option.action) - action.to) <= 0.15 * action.to);

/** makes your move, noting it for the tab if the coach judged it */
function play(game: GameState, action: Action, cost?: number) {
  const {advice} = coach;
  if (advice && cost !== undefined) {
    const good =
      sameAction(action, advice.best) ||
      cost <= closeCall(potSize(game)) ||
      (!!advice.exploit && sameAction(action, advice.exploit.action));
    recordDecision(good);
    table.moves.push({
      street: game.street,
      yours: action,
      coach: advice.best,
      cost,
      good,
      facingBet: game.toMatch > 0,
      most: game.seats[HUMAN].stack + game.seats[HUMAN].bet,
    });
  }
  table.nudge = null;
  commit(applyAction($state.snapshot(game) as GameState, action));
}
export const dismissNudge = () => (table.nudge = null);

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
/** after the tab: deal the next hand */
export function continueAfterHand() {
  if (!table.game?.result) return;
  commit(nextHand($state.snapshot(table.game) as GameState));
}
export function openTable() {
  table.screen = 'table';
  settleFor(screenChangeMs());
  schedule();
}
export function leaveTable() {
  table.screen = 'home';
  table.nudge = null;
  clearTimeout(beat);
}
