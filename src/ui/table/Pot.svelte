<!-- The pot in the middle of the felt. It grows only once the bets have landed in it. -->
<script lang="ts">
  import {untrack} from 'svelte';
  import {BEAT_MS} from '../../app/pace.svelte.ts';
  import {table} from '../../app/tableState.svelte.ts';
  import {reducedMotion} from '../../lib/motion.ts';
  import {potSize, type GameState} from '../../model/game.ts';
  import {play} from '../../app/sound.ts';
  import {popIn, popOut, pulse} from '../motion.ts';
  import {chipsFor, stacked} from './chips.ts';
  import Chips from './Chips.svelte';
  import {money} from './describe.ts';
  import type {TableGeometry} from './layout.ts';

  let {game, geometry}: {game: GameState; geometry: TableGeometry} = $props();

  const pot = $derived(potSize(game));
  /** the pot in the middle: this street's bets still sit with their players */
  const potInMiddle = $derived(
    !game.result ? pot - game.seats.reduce((sum, seat) => sum + seat.bet, 0) : table.pot === 'middle' ? pot : 0,
  );
  /** ...and its total grows once they have landed in it */
  let potShown = $state(untrack(() => potInMiddle));
  $effect(() => {
    const total = potInMiddle;
    if (total > untrack(() => potShown)) play('sweep', {delay: BEAT_MS.sweep * 0.45});
    const landing = setTimeout(() => (potShown = total), BEAT_MS.sweep);
    if (reducedMotion.matches || total < untrack(() => potShown)) potShown = total;
    return () => clearTimeout(landing);
  });
</script>

<div class="pot" style:left="{geometry.pot.x}px" style:top="{geometry.pot.y}px">
  {#if potShown}
    <span class="potChip" id="pot" in:popIn out:popOut {@attach pulse(potShown)} aria-label="Pot {money(potShown)}">
      {#if geometry.potChip}
        <span class="pile" in:popIn out:popOut>
          <Chips columns={stacked(chipsFor(potShown), 5, 5)} width={geometry.potChip} />
        </span>
      {/if}
      Pot <b>{money(potShown)}</b>
    </span>
  {/if}
</div>

<style>
  .pot {
    position: absolute;
    translate: -50% -50%;
    display: grid;
    justify-content: center;
    /* the new cards come out under it */
    z-index: 11;
    transition: top var(--dur-slow) var(--ease-out);
  }
  /* its chips, on the felt behind the label */
  .pile {
    position: absolute;
    left: 50%;
    bottom: calc(100% + 2px);
    translate: -50% 0;
  }
  .potChip {
    position: relative;
    padding: 4px 11px;
    border-radius: 12px;
    background: rgb(20 8 6 / 0.72);
    font: 600 14px/1 var(--font-ui);
    color: var(--text-dim);
    white-space: nowrap;
  }
  .potChip b {
    color: var(--text);
    font-size: 16px;
  }
</style>
