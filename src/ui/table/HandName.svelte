<!-- What your cards make with the board ("Two pair"), lettered on the felt between the two. It changes only once the card
     that changes it lies face up, and lights up when it wins. -->
<script lang="ts">
  import {untrack} from 'svelte';
  import {boardDelay} from '../../app/pace.svelte.ts';
  import {HUMAN, table} from '../../app/tableState.svelte.ts';
  import {idOf} from '../../model/cards.ts';
  import {evaluate, handType} from '../../model/evaluate.ts';
  import {capital} from '../../model/explain.ts';
  import {BOARD_SIZE, type GameState} from '../../model/game.ts';
  import {popIn, popOut, pulse} from '../motion.ts';
  import type {TableGeometry} from './layout.ts';

  let {game, geometry, won}: {game: GameState; geometry: TableGeometry; won: boolean} = $props();

  /** from a street's cards setting off until they lie face up */
  const LANDING_MS = 760;
  /** the board's cards that lie face up; with everyone all in they come street by street */
  let landed = $state(untrack(() => table.boardBefore));
  $effect(() => {
    const dealt = game.board.length;
    landed = Math.min(table.boardBefore, dealt);
    const landings = [BOARD_SIZE.flop, BOARD_SIZE.turn, BOARD_SIZE.river]
      .filter((cards) => cards > table.boardBefore && cards <= dealt)
      .map((cards) => setTimeout(() => (landed = cards), boardDelay(cards - 1) + LANDING_MS));
    return () => landings.forEach(clearTimeout);
  });

  const you = $derived(game.seats[HUMAN]);
  const name = $derived(
    landed && !you.folded ? handType(evaluate([...you.hole, ...game.board.slice(0, landed)].map(idOf))) : null,
  );
</script>

<div
  class={['handName', {won}]}
  style:left="{geometry.handName.x}px"
  style:top="{geometry.handName.y}px"
  style:font-size="{geometry.handName.size}px"
  {@attach pulse(won)}
>
  {#each name ? [name] : [] as shown (shown)}
    <!-- the next name waits for this one to be mostly gone -->
    <p class="name" id="handName" aria-label="You have: {shown}" in:popIn={{delay: 120}} out:popOut>{capital(shown)}</p>
  {/each}
</div>

<style>
  .handName {
    position: absolute;
    translate: -50% -50%;
    display: grid;
    place-items: center;
    /* your winning cards hop up behind it */
    z-index: 31;
    pointer-events: none;
    transition:
      top var(--dur-slow) var(--ease-out),
      font-size var(--dur-slow) var(--ease-out);
  }
  .name {
    grid-area: 1 / 1;
    margin: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    font: 1em/1 var(--font-script);
    color: var(--mustard);
    white-space: nowrap;
    text-shadow: 0 1px 2px rgb(20 8 6 / 0.9);
    transition:
      color var(--dur-base) var(--ease-out),
      text-shadow var(--dur-base) var(--ease-out);
  }
  /* a sign painter's stroke on each side, drawn outward */
  .name::before,
  .name::after {
    content: '';
    width: 18px;
    height: 1.5px;
    border-radius: 1px;
    background: linear-gradient(to left, currentColor, transparent);
    transform-origin: right;
  }
  .name::after {
    background: linear-gradient(to right, currentColor, transparent);
    transform-origin: left;
  }
  .won .name {
    color: var(--neon-mustard);
    text-shadow:
      0 1px 2px rgb(20 8 6 / 0.9),
      0 0 12px rgb(255 196 74 / 0.8);
  }
  @media (prefers-reduced-motion: no-preference) {
    .name::before,
    .name::after {
      animation: drawn var(--dur-slow) var(--ease-out) 300ms backwards;
    }
  }
  @keyframes drawn {
    from {
      transform: scaleX(0);
    }
  }
</style>
