/* Who the opponents are and how hard they play. Apart from bots.ts so the page can load it without the engine. Pure. */
import {makeRandom, shuffled} from './random.ts';

export type Difficulty = 'easy' | 'medium' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];

export type Character = 'balanced' | 'caller' | 'tight' | 'wild' | 'loose';

/** a $1/$2 table: mostly people who limp and call, a couple who wait for a hand, one who won't stop raising, one who plays
    well */
const REGULARS: readonly Character[] = ['caller', 'caller', 'caller', 'tight', 'tight', 'loose', 'wild', 'balanced'];

/** who sits where, kept for the whole game: the player finds out by watching */
export function castCharacters(players: number, difficulty: Difficulty, seed: number): Character[] {
  if (difficulty === 'hard') return Array.from({length: players}, () => 'balanced');
  // nobody plays well on Easy, and one opponent alone always has a habit
  const crowd = REGULARS.filter((who) => who !== 'balanced' || (difficulty === 'medium' && players > 2));
  const deck = shuffled(crowd, makeRandom(seed));
  return Array.from({length: players}, (_, seat) => (seat === 0 ? 'balanced' : deck[(seat - 1) % deck.length]));
}
