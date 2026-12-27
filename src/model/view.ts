/* What one seat can know. The bots and the coach decide from a PlayerView only, so no one peeks (test/model.js). Pure. */
import type {Card} from './cards.ts';
import {
  legalActions,
  type GameState,
  type LegalActions,
  type LoggedAction,
  type SeatState,
  type Street,
} from './game.ts';

export type PublicSeat = Omit<SeatState, 'hole'>;

export interface PlayerView {
  seat: number;
  hole: Card[];
  players: number;
  button: number;
  seats: PublicSeat[];
  board: Card[];
  street: Street;
  turn: number | null;
  toMatch: number;
  lastRaiseSize: number;
  raises: number;
  log: LoggedAction[];
  legal: LegalActions;
}

export function viewFor(state: GameState, seat: number): PlayerView {
  return {
    seat,
    hole: [...state.seats[seat].hole],
    players: state.players,
    button: state.button,
    seats: state.seats.map(({hole: _hole, ...open}) => ({...open})),
    board: [...state.board],
    street: state.street,
    turn: state.turn,
    toMatch: state.toMatch,
    lastRaiseSize: state.lastRaiseSize,
    raises: state.raises,
    log: state.log.map((action) => ({...action})),
    legal: legalActions(state),
  };
}

/** everything put in so far */
export const potNow = (view: Pick<PlayerView, 'seats'>) => view.seats.reduce((sum, seat) => sum + seat.total, 0);
