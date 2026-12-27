/* The table's pace: how long each automatic beat takes, and when cards and chips set off. */
import {table} from './tableState.svelte.ts';

/** Milliseconds for each automatic beat at normal pace. Tests shrink them through `pace.scale` (window.T.pace). */
export const BEAT_MS = {
  /** a bot's move, from the one before it */
  bot: 620,
  /** ...once you are out of the hand */
  botAfterYouFold: 260,
  /** the cards flying out at the start of a hand */
  deal: 1300,
  /** the bets on their way into the pot, before anything else moves */
  sweep: 420,
  /** new cards on the board, before anyone acts */
  street: 800,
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
} as const;
/** how a street's cards go out: the flop's one after another; with everyone all in, each street in its own time */
const FLOP_STAGGER_MS = 110;
const RUNOUT_STREET_MS = 850;
/** beats left once you ask to skip to the end of a hand you folded */
export const SKIP_SCALE = 0.08;
export const pace = $state({scale: 1});

/** ms the bets take into the pot before the cards that follow them move */
export const sweepDelay = () => (table.betsSwept ? BEAT_MS.sweep : 0);
/** when a new card of the board goes out, ms from now */
export function boardDelay(index: number): number {
  const {boardBefore} = table;
  const streetsFirst = index < 3 ? 0 : boardBefore < 3 ? index - 2 : index - boardBefore;
  return sweepDelay() + (index < 3 ? index * FLOP_STAGGER_MS : 0) + streetsFirst * RUNOUT_STREET_MS;
}
