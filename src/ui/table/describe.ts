/* Moves in the words a player would use at the table. */
import type {Action} from '../../model/game.ts';

export const money = (amount: number) => `$${Math.round(amount).toLocaleString('en-US')}`;
export const signedMoney = (amount: number) => (amount < 0 ? '−' : amount > 0 ? '+' : '') + money(Math.abs(amount));

const EARLY = ['UTG', '+1', '+2'];
/** a seat's position the way players say it: BTN, SB, BB, UTG... */
export function positionName(seat: number, button: number, players: number): string {
  const fromButton = (seat - button + players) % players;
  if (players === 2) return fromButton ? 'BB' : 'BTN';
  if (fromButton < 3) return ['BTN', 'SB', 'BB'][fromButton];
  const beforeButton = players - fromButton;
  // six players: UTG, HJ, CO; nine: UTG, +1, +2, LJ, HJ, CO
  return fromButton === 3 ? 'UTG' : beforeButton <= 3 ? ['CO', 'HJ', 'LJ'][beforeButton - 1] : EARLY[fromButton - 3];
}

export interface Spot {
  /** a bet is already out on this street (before the flop, the big blind) */
  facingBet: boolean;
  /** the most this seat can put in on this street */
  most: number;
}
export function describeAction(action: Action, {facingBet, most}: Spot): string {
  switch (action.type) {
    case 'fold':
      return 'Fold';
    case 'check':
      return 'Check';
    case 'call':
      return 'Call';
    case 'raise':
      if (action.to >= most) return `All in ${money(action.to)}`;
      return facingBet ? `Raise to ${money(action.to)}` : `Bet ${money(action.to)}`;
  }
}
