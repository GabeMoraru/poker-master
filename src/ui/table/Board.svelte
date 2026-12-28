<!-- The five cards in the middle, street by street. -->
<script lang="ts">
  import {boardDelay} from '../../app/pace.svelte.ts';
  import {table} from '../../app/tableState.svelte.ts';
  import type {Card} from '../../model/cards.ts';
  import type {GameState} from '../../model/game.ts';
  import {dealtFrom, flopSpread, tossed, turnDelay} from './flights.ts';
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

  const GAP_PX = 4;
  const toBoard = (card: Element, index: number) => {
    const [from, delay] = [geometry.pot, boardDelay(index)];
    return index < 3
      ? flopSpread(card, {from, delay, along: index * (geometry.board.width + GAP_PX)})
      : dealtFrom(card, {from, delay});
  };
</script>

<div
  class="board"
  style:left="{geometry.board.x}px"
  style:top="{geometry.board.y}px"
  style:--card-width="{geometry.board.width}px"
>
  {#each [table.dealsSoFar] as deal (deal)}
    <div class="dealt" out:tossed={14}>
      {#each game.board as card, i (i)}
        <div class="boardCard" in:toBoard={i}>
          <TurnedCard
            {card}
            delay={turnDelay(boardDelay(i))}
            still={i < table.boardBefore}
            lit={highlight.includes(card)}
            won={winning.indexOf(card)}
          />
        </div>
      {/each}
    </div>
  {/each}
</div>

<style>
  .board {
    position: absolute;
    translate: -50% -50%;
    display: grid;
    justify-content: flex-start;
    z-index: 10;
    transition:
      top var(--dur-slow) var(--ease-out),
      width var(--dur-slow) var(--ease-out),
      height var(--dur-slow) var(--ease-out),
      background-size var(--dur-slow) var(--ease-out);
    height: calc(var(--card-width) * 1.4);
    width: calc(var(--card-width) * 5 + 16px);
    /* printed on the felt: where the five cards go */
    background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 140'%3E%3Crect x='2' y='2' width='96' height='136' rx='8' fill='none' stroke='%23f6d6aa' stroke-opacity='.2' stroke-width='2'/%3E%3C/svg%3E")
      0 0 / var(--card-width) 100% space no-repeat;
  }
  /* one deal's cards; the next deal's come out over them while they leave */
  .dealt {
    grid-area: 1 / 1;
    display: flex;
    gap: 4px;
  }
  .boardCard {
    width: var(--card-width);
    transition: width var(--dur-slow) var(--ease-out);
  }
</style>
