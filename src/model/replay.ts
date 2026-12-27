/* Builds the state a written hand history leads to, so tests can ask the coach about any spot. Pure. */
import type {Card} from './cards.ts';
import {applyAction, dealHand, type Action, type GameState} from './game.ts';

export interface HandHistory {
  players: number;
  button: number;
  /** the seat asking */
  hero: number;
  hole: Card[];
  board: Card[];
  /** in order, blinds left out; the streets follow by themselves */
  actions: Action[];
  /** starting stacks in dollars (default: STACK each) */
  stacks?: number[];
}

export function replayHand({players, button, hero, hole, board, actions, stacks}: HandHistory): GameState {
  const start = dealHand({players, button, holes: {[hero]: hole}, board, stacks});
  const state = actions.reduce(applyAction, start);
  if (state.board.length !== board.length)
    throw new Error(`replayHand: the actions reach ${state.board.length} board cards, not ${board.length}`);
  return state;
}
