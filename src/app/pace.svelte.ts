/* The table's pace: how long each automatic beat takes, and when cards and chips set off. */
import {potSize, type Action, type GameState} from '../model/game.ts';
import {table} from './tableState.svelte.ts';

/** Milliseconds for each automatic beat at normal pace. Tests shrink them through `pace.scale` (window.T.pace). */
export const BEAT_MS = {
  /** an opponent's move, from the one before it: a check or a fold nobody has to think about */
  bot: 480,
  /** ...more to put chips out, and up to this much more over a bet the size of the pot */
  botPutsChipsOut: 220,
  botWeighsBet: 1300,
  /** the cards flying out at the start of a hand */
  deal: 1300,
  /** the bets on their way into the pot, before anything else moves */
  sweep: 420,
  /** new cards on the board, before anyone acts */
  street: 1000,
  /** the move that ends a street stays on the table, before the bets are swept in */
  lastMove: 480,
  /** the last card of the board landing, before the first hand is shown */
  river: 600,
  /** one player's hand shown or mucked, before the next one's */
  show: 700,
  /** the hands seen, before the pot is paid */
  showdown: 700,
  /** everyone else folded, before the pot is paid */
  uncontested: 100,
  /** the pot on its way to the winner */
  pay: 520,
  /** the winner lit up, before the tab */
  paid: 500,
  /** you won: the last of your chips landing on your stack, before it counts */
  yourChips: 320,
  /** ...and your winning cards and the glow, before the tab */
  yourWin: 1100,
} as const;
/** how a street's cards go out: the top card burned first, the flop's three as one; with everyone all in, each street in
    its own time */
export const BURN_MS = 200;
const RUNOUT_STREET_MS = 1050;
/** the opponents' beats left once you are out of the hand */
const OUT_OF_HAND_SCALE = 0.45;
/** how long an opponent takes over a move, as people do: by what everyone can see, so it gives no hand away */
export function thinkMs(game: GameState, action: Action, youAreIn: boolean): number {
  const seat = game.seats[game.turn!];
  const toCall = Math.min(game.toMatch - seat.bet, seat.stack);
  // before the flop poor cards go straight in, and a limp needs no thought (the big blind counts as a raise)
  const easy = game.street === 'preflop' && (action.type === 'fold' || game.raises < 2);
  const weighs = easy ? 0 : Math.min(1, toCall / (potSize(game) - toCall));
  const ms = BEAT_MS.bot + (action.type === 'raise' ? BEAT_MS.botPutsChipsOut : 0) + weighs * BEAT_MS.botWeighsBet;
  // some moves come quicker than others, and the same one always the same
  const mood = 0.75 + (((game.randomState >>> 3) + 37 * game.log.length) % 100) / 160;
  return ms * mood * (youAreIn ? 1 : OUT_OF_HAND_SCALE);
}
/** beats left once you ask to skip to the end of a hand you folded */
export const SKIP_SCALE = 0.08;
export const pace = $state({scale: 1});

/** ms the bets take into the pot before the cards that follow them move */
export const sweepDelay = () => (table.betsSwept ? BEAT_MS.sweep : 0);
/** when a new card of the board goes out, ms from now */
export function boardDelay(index: number): number {
  const {boardBefore} = table;
  const streetsFirst = index < 3 ? 0 : boardBefore < 3 ? index - 2 : index - boardBefore;
  return sweepDelay() + BURN_MS + streetsFirst * RUNOUT_STREET_MS;
}
