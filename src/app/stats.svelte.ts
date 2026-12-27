/* Lifetime record on this device: hands, winnings, and how often your moves matched the coach. */
import {loadSaved, save, STORAGE_KEYS} from '../lib/storage.ts';

export interface Stats {
  handsPlayed: number;
  /** dollars, over every game */
  winnings: number;
  decisions: number;
  /** ...as good as the coach's best move */
  decisionsMatchingCoach: number;
}
const EMPTY: Stats = {handsPlayed: 0, winnings: 0, decisions: 0, decisionsMatchingCoach: 0};

export const stats: Stats = $state({...EMPTY, ...loadSaved<Partial<Stats>>(STORAGE_KEYS.stats)});
const persist = () => save(STORAGE_KEYS.stats, $state.snapshot(stats));

export function recordDecision(matchedCoach: boolean) {
  stats.decisions++;
  if (matchedCoach) stats.decisionsMatchingCoach++;
  persist();
}
export function recordHand(won: number) {
  stats.handsPlayed++;
  stats.winnings += won;
  persist();
}
/** whole percent of your moves that matched the coach, or null before any */
export const coachMatchPercent = () =>
  stats.decisions ? Math.round((100 * stats.decisionsMatchingCoach) / stats.decisions) : null;
