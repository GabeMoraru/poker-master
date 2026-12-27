/* The coach on your decision: asked when you are up, its answer read by the coach's card and by yourMove.svelte.ts. */
import type {Advice} from '../model/advice.ts';
import type {GameState} from '../model/game.ts';
import type {Reads} from '../model/reads.ts';
import {viewFor} from '../model/view.ts';
import {HUMAN, table, yourTurn} from './tableState.svelte.ts';
import {askCoach} from './thinker.ts';

/** the coach on your decision; `advice` is null while it thinks */
export const coach = $state({
  advice: null as Advice | null,
  thinking: false,
  failed: false,
  /** weighing a size of yours it had not considered; your moves wait */
  judging: false,
});

export function consultCoach(game: GameState) {
  if (coach.advice || coach.thinking) return;
  coach.thinking = true;
  coach.failed = false;
  askCoach(viewFor($state.snapshot(game) as GameState, HUMAN), $state.snapshot(table.reads) as Reads)
    .then((advice) => {
      if (table.game === game) coach.advice = advice;
    })
    .catch((error: unknown) => {
      console.error('The coach could not decide', error);
      if (table.game === game) coach.failed = true;
    })
    .finally(() => {
      coach.thinking = false;
      // the hand moved on while it thought
      if (table.game && table.game !== game && yourTurn() && !coach.advice) consultCoach(table.game);
    });
}
