/* Your move: judged by the coach, asked about when it is costly (Hints), noted for the tab, then played. */
import {closeCall, sameAction, valueOf, type Advice} from '../model/advice.ts';
import {explainMistake} from '../model/explain.ts';
import {applyAction, potSize, type Action, type GameState} from '../model/game.ts';
import type {Reads} from '../model/reads.ts';
import {viewFor} from '../model/view.ts';
import {coach} from './coach.svelte.ts';
import {settings} from './settings.svelte.ts';
import {recordDecision} from './stats.svelte.ts';
import {commit} from './table.svelte.ts';
import {HUMAN, mostYouCanPutIn, table, yourTurn} from './tableState.svelte.ts';
import {askCoach} from './thinker.ts';

/** a move the coach thinks costs this share of the pot (and dollars) or more gets a "Sure?" in Hints mode */
const NUDGE_POT_SHARE = 0.08;
const NUDGE_DOLLARS = 1;
/** dollars from which a move counts as costly in this pot */
export const costlyFrom = (pot: number) => Math.max(NUDGE_DOLLARS, NUDGE_POT_SHARE * pot);

/** Your move. In Hints mode a move the coach thinks is costly asks first (`confirmed` plays it anyway). A move made
    before the coach has finished thinking is played unjudged. */
export function act(action: Action, {confirmed = false} = {}): void {
  const game = table.game;
  if (!game || !yourTurn()) throw new Error('act: it is not your turn');
  if (coach.judging) return;
  const {advice} = coach;
  if (!advice) return play(game, action);
  if (confirmed && table.nudge) return play(game, action, table.nudge.cost);
  const judge = (weighed: Advice) => {
    const value = valueOf(weighed, action);
    const cost = value === null ? 0 : Math.max(0, weighed.options[0].expectedValue - value);
    if (settings.learning === 'hints' && !confirmed && cost >= costlyFrom(potSize(game)))
      table.nudge = {action, cost, reason: explainMistake(action, advice)};
    else play(game, action, cost);
  };
  if (settings.learning !== 'hints' || !isNewSize(advice, action, game)) return judge(advice);
  // a size of your own it had not weighed: it does so before it says anything
  coach.judging = true;
  askCoach(viewFor($state.snapshot(game) as GameState, HUMAN), $state.snapshot(table.reads) as Reads, sizeOf(action))
    .catch((error: unknown) => {
      console.error('The coach could not weigh that size', error);
      return advice;
    })
    .then((weighed) => {
      coach.judging = false;
      if (table.game === game && table.screen === 'table') judge(weighed);
    });
}
const sizeOf = (action: Action) => (action.type === 'raise' ? action.to : 0);
/** a bet after the flop well off every size the coach weighed */
const isNewSize = (advice: Advice, action: Action, game: GameState) =>
  action.type === 'raise' &&
  game.street !== 'preflop' &&
  !advice.options.some((option) => Math.abs(sizeOf(option.action) - action.to) <= 0.15 * action.to);

/** makes your move, noting it for the tab if the coach judged it */
function play(game: GameState, action: Action, cost?: number) {
  const {advice} = coach;
  if (advice && cost !== undefined) {
    const good =
      sameAction(action, advice.best) ||
      cost <= closeCall(potSize(game)) ||
      (!!advice.exploit && sameAction(action, advice.exploit.action));
    recordDecision(good);
    table.moves.push({
      street: game.street,
      yours: action,
      coach: advice.best,
      big: cost >= costlyFrom(potSize(game)),
      good,
      facingBet: game.toMatch > 0,
      most: mostYouCanPutIn(game),
    });
  }
  table.nudge = null;
  commit(applyAction($state.snapshot(game) as GameState, action));
}
export const dismissNudge = () => (table.nudge = null);
