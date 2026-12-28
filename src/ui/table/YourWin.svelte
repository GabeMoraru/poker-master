<!-- A hand you won: its chips tossed one by one from the pot onto your stack, then a warm glow over your side of the felt. -->
<script lang="ts">
  import {BEAT_MS} from '../../app/pace.svelte.ts';
  import {play} from '../../app/sound.ts';
  import {table, youWon} from '../../app/tableState.svelte.ts';
  import {fadeOut, popIn} from '../motion.ts';
  import {chipsFor} from './chips.ts';
  import Chips from './Chips.svelte';
  import {chipToYou} from './flights.ts';
  import type {TableGeometry} from './layout.ts';

  let {
    winnings,
    geometry,
  }: {
    /** what you take out of the pot */
    winnings: number;
    geometry: TableGeometry;
  } = $props();

  const MOST_CHIPS = 14;
  const chips = $derived(
    chipsFor(winnings)
      .flatMap(({value, count}) => Array.from({length: Math.min(count, MOST_CHIPS)}, () => value))
      .slice(0, MOST_CHIPS),
  );
  $effect(() => {
    if (table.pot === 'paying' && youWon()) play('chip', {delay: BEAT_MS.pay, times: chips.length});
  });
</script>

{#if table.pot === 'paying' && youWon()}
  <div class="yourChips" style:left="{geometry.yourStack.x}px" style:top="{geometry.yourStack.y - 16}px" out:fadeOut>
    {#each chips as value, index (index)}
      <span class="flyingChip" in:chipToYou|global={{pot: geometry.pot, index, count: chips.length}}>
        <Chips columns={[[value]]} width={geometry.yourStack.chip} />
      </span>
    {/each}
  </div>
{/if}
{#if table.pot === 'paid' && youWon()}
  <div
    class="glow"
    style:left="{geometry.hole.x}px"
    style:top="{geometry.hole.y}px"
    style:width="{geometry.felt.width}px"
    in:popIn
    out:fadeOut
  ></div>
{/if}

<style>
  .yourChips {
    position: absolute;
    z-index: 32;
    pointer-events: none;
  }
  /* seen only on its way: where it lands the stack grows */
  .flyingChip {
    position: absolute;
    translate: -50% -50%;
    opacity: 0;
  }
  /* light on the felt, under the cards and the plates */
  .glow {
    position: absolute;
    translate: -50% -50%;
    z-index: 5;
    aspect-ratio: 1.5;
    pointer-events: none;
    background: radial-gradient(closest-side, rgb(255 196 74 / 0.5), rgb(255 170 60 / 0.2) 55%, transparent);
    transition: top var(--dur-slow) var(--ease-out);
  }
</style>
