/* The 52 cards. The game and the screen use strings ('AS', 'TD'); the solver uses ids 0..51 (rank * 4 + suit). Pure. */
export type Suit = 'C' | 'D' | 'H' | 'S';
export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'T' | 'J' | 'Q' | 'K' | 'A';
export type Card = `${Rank}${Suit}`;

export const SUITS: readonly Suit[] = ['C', 'D', 'H', 'S'];
export const RANKS: readonly Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const SUIT_SYMBOL: Record<Suit, string> = {C: '♣', D: '♦', H: '♥', S: '♠'};
export const SUIT_NAME: Record<Suit, string> = {C: 'clubs', D: 'diamonds', H: 'hearts', S: 'spades'};
export const RANK_NAME = [
  'twos',
  'threes',
  'fours',
  'fives',
  'sixes',
  'sevens',
  'eights',
  'nines',
  'tens',
  'jacks',
  'queens',
  'kings',
  'aces',
] as const;

export const cardOf = (id: number): Card => `${RANKS[id >> 2]}${SUITS[id & 3]}`;
export const idOf = (card: Card): number => {
  const rank = RANKS.indexOf(card[0] as Rank);
  const suit = SUITS.indexOf(card[1] as Suit);
  if (rank < 0 || suit < 0 || card.length !== 2) throw new Error(`idOf: not a card: ${card}`);
  return rank * 4 + suit;
};
export const DECK: readonly Card[] = Array.from({length: 52}, (_, id) => cardOf(id));

export const suitOf = (card: Card): Suit => card[1] as Suit;
export const rankOf = (card: Card): Rank => card[0] as Rank;
export const isRed = (suit: Suit) => suit === 'H' || suit === 'D';
/** a rank as printed on a card: ten is "10" */
export const rankLabel = (rank: Rank) => (rank === 'T' ? '10' : rank);
export const shortName = (card: Card) => rankLabel(rankOf(card)) + SUIT_SYMBOL[suitOf(card)];
