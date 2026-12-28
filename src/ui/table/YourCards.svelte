<!-- Your two cards, face up under the table. -->
<script lang="ts">
  import {HUMAN, table} from '../../app/tableState.svelte.ts';
  import type {Card} from '../../model/cards.ts';
  import type {GameState} from '../../model/game.ts';
  import {dealDelay, dealtFrom, tossed, turnDelay} from './flights.ts';
  import type {TableGeometry} from './layout.ts';
  import TurnedCard from './TurnedCard.svelte';

  let {
    game,
    geometry,
    highlight,
    winning,
  }: {
    game: GameState;
    geometry: TableGeometry;
    /** the cards the coach's hint is about */
    highlight: Card[];
    /** the five cards you won with */
    winning: Card[];
  } = $props();

  const you = $derived(game.seats[HUMAN]);
</script>

<div
  class={['hole', {folded: you.folded}]}
  id="hole"
  style:left="{geometry.hole.x}px"
  style:top="{geometry.hole.y}px"
  style:--card-width="{geometry.hole.width}px"
>
  {#each [table.dealsSoFar] as deal (deal)}
    <div class="dealt" out:tossed={14}>
      {#each you.hole as card, i (i)}
        {const delay = $derived(dealDelay(HUMAN, i, game))}
        <div class="holeCard" in:dealtFrom|global={{from: geometry.pot, delay, still: !table.dealtHere}}>
          <TurnedCard
            {card}
            delay={turnDelay(delay)}
            still={!table.dealtHere}
            lit={highlight.includes(card)}
            won={winning.indexOf(card)}
          />
        </div>
      {/each}
    </div>
  {/each}
</div>

<style>
  .hole {
    position: absolute;
    translate: -50% -50%;
    display: grid;
    justify-content: center;
    z-index: 30;
    transition:
      top var(--dur-slow) var(--ease-out),
      opacity var(--dur-base) var(--ease-out);
  }
  .hole.folded {
    opacity: 0.4;
  }
  /* one deal's cards; the next deal's come out over them while they leave */
  .dealt {
    grid-area: 1 / 1;
    display: flex;
    gap: 4px;
  }
  .holeCard {
    width: var(--card-width);
    transition: width var(--dur-slow) var(--ease-out);
  }
</style>
