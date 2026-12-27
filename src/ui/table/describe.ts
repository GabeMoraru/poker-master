/* Moves in the words a player would use at the table. */
import type {Action} from '../../model/game.ts';

export const money = (amount: number) => `$${Math.round(amount)}`;
export const signedMoney = (amount: number) => (amount < 0 ? '−' : amount > 0 ? '+' : '') + money(Math.abs(amount));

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
