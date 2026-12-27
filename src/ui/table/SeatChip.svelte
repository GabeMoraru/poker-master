<!-- What a seat put in on this street, its last move, or what it won: a chip on the plate's inner corner. -->
<script lang="ts">
  import {HUMAN, table} from '../../app/tableState.svelte.ts';
  import type {GameState} from '../../model/game.ts';
  import {showdownOrder} from '../../model/showdown.ts';
  import {popIn, popOut, pulse} from '../motion.ts';
  import {money} from './describe.ts';
  import {chipsToPot, potToWinner} from './flights.ts';
  import type {TableGeometry} from './layout.ts';

  let {
    game,
    geometry,
    seat,
    winnings,
  }: {
    game: GameState;
    geometry: TableGeometry;
    seat: number;
    /** what the seat takes out of the pot */
    winnings: number;
  } = $props();

  const WORD: Record<string, string> = {fold: 'Fold', check: 'Check', call: 'Call', raise: 'Raise'};
  const state = $derived(game.seats[seat]);
  const spot = $derived(geometry.seats[seat]);
  /** its last move on this street: what the chip says when it put nothing in */
  const move = $derived(game.log.findLast((action) => action.seat === seat && action.street === game.street));
  const mucked = $derived(
    showdownOrder(game)
      .slice(0, table.handsTurned)
      .some((turn) => turn.seat === seat && !turn.shows),
  );
  const place = $derived(['chip', spot.inner, {top: spot.cardsBelow, you: seat === HUMAN}]);
</script>

{#each state.bet && !game.result ? [game.street] : [] as street (street)}
  <span class={place} data-bet={state.bet} in:popIn out:chipsToPot={geometry.pot}>
    <i aria-hidden="true"></i><span {@attach pulse(state.bet)}>{money(state.bet)}</span>
  </span>
{/each}
{#if !state.bet && move && !game.result}
  <span class={[place, 'said']} in:popIn out:popOut>{WORD[move.type]}</span>
{/if}
{#if mucked && table.pot === 'middle'}
  <span class={[place, 'said']} in:popIn out:popOut>Muck</span>
{/if}
{#if table.pot !== 'middle' && winnings}
  <span class={[place, 'won']} in:potToWinner={geometry.pot} out:popOut>
    <i aria-hidden="true"></i>+{money(winnings)}
  </span>
{/if}

<style>
  .chip {
    position: absolute;
    z-index: 2;
    bottom: -10px;
    right: -16px;
    height: 20px;
    padding: 0 7px 0 3px;
    border-radius: 10px;
    display: flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
    background: rgb(20 8 6 / 0.94);
    color: var(--text);
    font: 700 13px/1 var(--font-ui);
    box-shadow:
      0 0 0 1px rgb(246 236 214 / 0.2),
      0 3px 6px -2px rgb(0 0 0 / 0.8);
  }
  .chip.left {
    right: auto;
    left: -16px;
  }
  /* top plates stand side by side: their bets hang under them, clear of each other */
  .chip.top {
    bottom: -18px;
    left: 50%;
    right: auto;
    translate: -50% 0;
  }
  /* your bet sits over your plate, clear of your cards */
  .chip.you {
    bottom: auto;
    top: -14px;
    right: 4px;
  }
  .chip i {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background:
      radial-gradient(circle, var(--brick) 0 34%, var(--coaster) 36% 46%, transparent 48%),
      repeating-conic-gradient(var(--coaster) 0 30deg, var(--brick) 30deg 60deg);
  }
  /* the pot, once it is won: clear of the stack it adds to and of the cards turned over */
  .chip.won {
    z-index: 4;
    bottom: -19px;
    background: var(--bottle-deep);
  }
  .chip.top.won {
    bottom: auto;
    top: -19px;
  }
  .chip.said {
    padding: 0 7px;
    color: var(--text-dim);
    font-weight: 600;
  }
</style>
