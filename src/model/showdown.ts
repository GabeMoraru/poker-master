/* Who turns their cards over at a showdown, in what order, and who mucks: casino cash-game rules. Pure. */
import {idOf} from './cards.ts';
import {evaluate} from './evaluate.ts';
import type {GameState} from './game.ts';

export interface Showing {
  seat: number;
  /** false: beaten by a hand already shown, so it goes to the muck unseen */
  shows: boolean;
}

/** The last to bet or raise on the river shows first, else the first seat left of the button; then clockwise. Players in a
    side pot go before those only in the main pot. */
export function showdownOrder(game: GameState): Showing[] {
  const {result, seats, players, board} = game;
  if (!result?.showdown) return [];
  const bettor = game.log.findLast((move) => move.street === 'river' && move.type === 'raise')?.seat;
  const first = bettor ?? (game.button + 1) % players;
  // a side pot only one player is in is not contested
  const pots = result.pots.filter((pot) => pot.contenders.length > 1);
  const potsOf = (seat: number) => pots.filter((pot) => pot.contenders.includes(seat));
  const score = (seat: number) => evaluate([...seats[seat].hole, ...board].map(idOf));
  const shown: number[] = [];
  return Array.from({length: players}, (_, step) => (first + step) % players)
    .filter((seat) => !seats[seat].folded)
    .sort((a, b) => potsOf(b).length - potsOf(a).length)
    .map((seat) => {
      const shows = potsOf(seat).some((pot) =>
        shown.every((other) => !pot.contenders.includes(other) || score(other) <= score(seat)),
      );
      if (shows) shown.push(seat);
      return {seat, shows};
    });
}

/** the seats that mucked once the first `turned` players have shown or mucked */
export const muckedSeats = (game: GameState, turned: number) =>
  showdownOrder(game)
    .slice(0, turned)
    .flatMap(({seat, shows}) => (shows ? [] : [seat]));
