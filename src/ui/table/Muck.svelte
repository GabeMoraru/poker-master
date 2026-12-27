<!-- The dealer's discards beside the pot: folded hands on one side, the card burned before each street on the other. -->
<script lang="ts">
  import {boardDelay, BURN_MS} from '../../app/pace.svelte.ts';
  import {HUMAN, table} from '../../app/tableState.svelte.ts';
  import {BOARD_SIZE, type GameState} from '../../model/game.ts';
  import {muckedSeats} from '../../model/showdown.ts';
  import CardBack from './CardBack.svelte';
  import {fadeOut} from '../motion.ts';
  import {dealtFrom, MUCK_MS, tossed} from './flights.ts';
  import type {TableGeometry} from './layout.ts';

  let {
    game,
    geometry,
    showHands,
  }: {
    game: GameState;
    geometry: TableGeometry;
    /** once the pot is paid the folded hands go back to their seats, open */
    showHands: boolean;
  } = $props();

  /** seats whose hands lie in the muck (yours stays in front of you, dimmed) */
  const folded = $derived(
    showHands && game.result && table.pot === 'paid'
      ? []
      : [
          ...game.log.filter((action) => action.type === 'fold').map((action) => action.seat),
          ...muckedSeats(game, table.handsTurned),
        ].filter((seat) => seat !== HUMAN),
  );
  /** the board's first card of each street dealt so far: one was burned before it */
  const streets = $derived([0, BOARD_SIZE.flop, BOARD_SIZE.turn].filter((firstCard) => firstCard < game.board.length));
  /** thrown there, not stacked: how the `index`th lies */
  const lies = (index: number) =>
    `translate(${((index * 37) % 9) - 4}px, ${((index * 23) % 7) - 3}px) rotate(${((index * 67) % 80) - 40}deg)`;
  /** shows up as the hand that slides there arrives */
  const landed = (_: Element) => ({delay: MUCK_MS - 120, duration: 120, css: (t: number) => `opacity: ${t}`});
</script>

{#each [table.dealsSoFar] as deal (deal)}
  <div class="pile muck" style:left="{geometry.muck.x}px" style:top="{geometry.muck.y}px" out:tossed>
    {#each folded as seat, i (seat)}
      <div class="lying" in:landed out:fadeOut>
        <div class="card" style:transform={lies(i * 2)}><CardBack /></div>
        <div class="card" style:transform={lies(i * 2 + 1)}><CardBack /></div>
      </div>
    {/each}
  </div>
  <div class="pile burned" style:left="{geometry.burned.x}px" style:top="{geometry.burned.y}px" out:tossed>
    {#each streets as firstCard, i (firstCard)}
      <div
        class="lying"
        in:dealtFrom={{
          from: geometry.pot,
          delay: boardDelay(firstCard) - BURN_MS,
          still: firstCard < table.boardBefore,
        }}
      >
        <div class="card" style:transform="translate({i * 3 - 3}px, {i - 1}px) rotate({i * 5 - 5}deg)">
          <CardBack />
        </div>
      </div>
    {/each}
  </div>
{/each}

<style>
  .pile {
    position: absolute;
    z-index: 5;
    width: 0;
    height: 0;
    transition: top var(--dur-slow) var(--ease-out);
  }
  .lying {
    position: absolute;
  }
  .card {
    position: absolute;
    left: -9px;
    top: -12.6px;
    width: 18px;
    height: 25.2px;
    filter: brightness(0.8) drop-shadow(0 1px 1px rgb(0 0 0 / 0.6));
  }
</style>
