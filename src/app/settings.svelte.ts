/* Player settings: the coach, the opponents' difficulty, the table's size, seeing every hand, sound. Saved on every change. */
import {DIFFICULTIES, type Difficulty} from '../model/characters.ts';
import {TABLE_SIZES} from '../model/game.ts';
import {loadSaved, save, STORAGE_KEYS} from '../lib/storage.ts';

/** off: just play. hints: the coach asks leading questions, one at a time, and nudges a costly move. optimal: shows the best move. */
export type LearningMode = 'off' | 'hints' | 'optimal';
export const LEARNING_MODES: readonly LearningMode[] = ['off', 'hints', 'optimal'];
export const LEARNING_LABEL: Record<LearningMode, string> = {off: 'Off', hints: 'Hints', optimal: 'Optimal'};

export interface Settings {
  learning: LearningMode;
  difficulty: Difficulty;
  /** players at the next table (the game in progress keeps its own) */
  players: number;
  /** once a hand is over, every opponent's cards turn over, folded ones too, until you continue */
  showHands: boolean;
  /** cards and chips can be heard */
  sound: boolean;
}

function initialSettings(): Settings {
  const saved = loadSaved<Partial<Settings>>(STORAGE_KEYS.settings);
  const oneOf = <T>(choices: readonly T[], value: unknown, otherwise: T) =>
    choices.includes(value as T) ? (value as T) : otherwise;
  return {
    learning: oneOf(LEARNING_MODES, saved?.learning, 'hints'),
    difficulty: oneOf(DIFFICULTIES, saved?.difficulty, 'medium'),
    players: oneOf<number>(TABLE_SIZES, saved?.players, 6),
    showHands: saved?.showHands === true,
    sound: saved?.sound !== false,
  };
}

export const settings: Settings = $state(initialSettings());

$effect.root(() => {
  $effect(() => save(STORAGE_KEYS.settings, $state.snapshot(settings)));
});

/** the neon sign in the header steps through the modes */
export function nextLearningMode() {
  settings.learning = LEARNING_MODES[(LEARNING_MODES.indexOf(settings.learning) + 1) % LEARNING_MODES.length];
}
