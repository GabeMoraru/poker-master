/* What is on the table: the game in progress and what the screen needs to know about it. Saved and restored here;
   changed by table.svelte.ts (the flow of a hand) and yourMove.svelte.ts. */
import type {Character, Difficulty} from '../model/characters.ts';
import {legalActions, type Action, type GameState, type Street} from '../model/game.ts';
import type {Reads} from '../model/reads.ts';
import {loadSaved, STORAGE_KEYS} from '../lib/storage.ts';

export const HUMAN = 0;
export type Screen = 'home' | 'table';
/** the regulars, by seat; seat 0 is you */
export const SEAT_NAMES = ['You', 'Dale', 'Marge', 'Lou', 'Rita', 'Hank', 'Bev', 'Gus', 'Peg'] as const;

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
  /** every hand lies open; the tab waits until you continue */
  viewingHands: false,
  skipping: false,
  nudge: null as Nudge | null,
  moves: [] as ReviewedMove[],
  /** counts every deal: keys the deal animation */
  dealsSoFar: 0,
  /** this hand was dealt in front of you, so its cards fly out; back at a hand in progress they lie in place */
  dealtHere: false,
  /** the board's cards that were already down before the latest ones */
  boardBefore: 0,
  /** bets were swept in just before them */
  betsSwept: false,
  /** cards are still on their way: nobody is up yet */
  settling: false,
  /** players who have shown or mucked so far at the showdown */
  handsTurned: 0,
  /** a finished hand's pot: in the middle, on its way to the winners, theirs */
  pot: 'middle' as 'middle' | 'paying' | 'paid',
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
  // a game saved before these were counted lacks them
  table.reads = saved.reads.map((read) => ({
    ...read,
    facedBetInCrowd: read.facedBetInCrowd ?? 0,
    couldBetInCrowd: read.couldBetInCrowd ?? 0,
  }));
  table.tabShown = !!saved.game.result;
  if (saved.game.result) Object.assign(table, {pot: 'paid', handsTurned: saved.game.players});
}
restore();

export const hasGameInProgress = () => !!table.game;
/** going all in: your chips, or fewer when nobody could call that much */
export const mostYouCanPutIn = (game: GameState) =>
  legalActions(game).raise?.max ?? game.seats[HUMAN].stack + game.seats[HUMAN].bet;
export const yourTurn = () => table.game?.turn === HUMAN;
export const youAreIn = () => !!table.game && !table.game.seats[HUMAN].folded;
