/* Who the opponents are and how hard they play. Apart from bots.ts so the page can load it without the engine. Pure. */
import {makeRandom, shuffled} from './random.ts';

export type Difficulty = 'easy' | 'medium' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];

export type Character = 'balanced' | 'caller' | 'tight' | 'wild' | 'loose';

/** who sits where, kept for the whole game: the player finds out by watching */
export function castCharacters(players: number, difficulty: Difficulty, seed: number): Character[] {
  if (difficulty === 'hard') return Array.from({length: players}, () => 'balanced');
  const random = makeRandom(seed);
  const deck = shuffled(['caller', 'tight', 'wild', 'loose'] as const, random);
  return Array.from({length: players}, (_, seat) => (seat === 0 ? 'balanced' : deck[(seat - 1) % deck.length]));
}
