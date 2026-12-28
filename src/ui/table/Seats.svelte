<!-- Every seat's plate on the rail: name, chips behind; with its cards (SeatCards), its chip (SeatChip) and the dealer button.
     A tap on a plate opens the coach's notes on that player. -->
<script lang="ts">
  import {HUMAN, nameOf, table} from '../../app/tableState.svelte.ts';
  import type {GameState} from '../../model/game.ts';
  import {popIn, popOut, pulse} from '../motion.ts';
  import DealerButton from './DealerButton.svelte';
  import {money, positionName} from './describe.ts';
  import {PLATE_HEIGHT_PX, type TableGeometry} from './layout.ts';
  import SeatCards from './SeatCards.svelte';
  import SeatChip from './SeatChip.svelte';
  import YourStack from './YourStack.svelte';

  let {
    game,
    geometry,
    showHands,
    onseat,
  }: {
    game: GameState;
    geometry: TableGeometry;
    /** once the pot is paid every hand turns over, folded ones too */
    showHands: boolean;
    onseat: (seat: number) => void;
  } = $props();

  /** what a seat takes out of the pot */
  const winnings = (seat: number) => (game.result ? game.result.net[seat] + game.seats[seat].total : 0);
</script>

{#each game.seats as state, seat (game.chairs[seat])}
  {const spot = $derived(geometry.seats[seat])}
  <!-- a won pot counts once it has arrived -->
  {const stack = $derived(state.stack - (table.pot === 'paid' ? 0 : winnings(seat)))}
  {const stackText = $derived(stack || table.pot === 'paid' ? money(stack) : 'All in')}
  {const position = $derived(positionName(seat, game.button, game.players))}
  <div
    class={[
      'seat',
      spot.inner,
      {
        top: spot.cardsBelow,
        you: seat === HUMAN,
        folded: state.folded,
        acting: game.turn === seat && !table.settling,
        winner: table.pot === 'paid' && winnings(seat) > 0,
        out: stack === 0,
      },
    ]}
    data-seat={seat}
    in:popIn
    out:popOut
    style:left="{spot.x}px"
    style:top="{spot.y}px"
    style:width="{geometry.plateWidth}px"
    style:height="{PLATE_HEIGHT_PX}px"
  >
    <SeatCards {game} {geometry} {seat} {showHands} />
    <button
      class="plate"
      onclick={() => onseat(seat)}
      aria-label="{nameOf(seat)}, {money(stack)}{state.folded ? ', folded' : ''}"
    >
      <span class="name">{nameOf(seat)}<i {@attach pulse(position)}>{position}</i></span>
      <span class="stack" {@attach pulse(stackText)}>{stackText}</span>
    </button>
    <SeatChip {game} {geometry} {seat} winnings={winnings(seat)} />
  </div>
  {#if seat === HUMAN}<YourStack amount={stack} place={geometry.yourStack} />{/if}
{/each}

<DealerButton {geometry} seat={game.button} />

<style>
  .seat {
    position: absolute;
    translate: -50% -50%;
    z-index: 20;
    transition:
      left var(--dur-slow) var(--ease-out),
      top var(--dur-slow) var(--ease-out),
      width var(--dur-slow) var(--ease-out);
  }
  /* your bet leaves over your cards */
  .you {
    z-index: 31;
  }
  .plate {
    appearance: none;
    position: absolute;
    inset: 0;
    border: 0;
    padding: 0 7px;
    border-radius: 9px;
    display: grid;
    align-content: center;
    text-align: left;
    /* one shade over a flat color, so a win can fade in and out */
    background: linear-gradient(transparent, rgb(0 0 0 / 0.46)) rgb(46 29 17 / 0.97);
    box-shadow:
      inset 0 0 0 1.5px rgb(226 169 59 / 0.28),
      0 5px 10px -4px rgb(0 0 0 / 0.85);
    transition:
      background-color var(--dur-base) var(--ease-out),
      box-shadow var(--dur-base) var(--ease-out),
      opacity var(--dur-base) var(--ease-out),
      scale var(--dur-fast) var(--ease-out);
  }
  /* a finger needs 44px: the plate is 36 tall, so its touch area reaches past it */
  .plate::after {
    content: '';
    position: absolute;
    inset: -4px;
  }
  .left .plate {
    text-align: right;
  }
  .name,
  .stack {
    white-space: nowrap;
  }
  .name {
    font: 600 13px/1.1 var(--font-ui);
    letter-spacing: 0.03em;
    color: var(--text-dim);
    transition: color var(--dur-base) var(--ease-out);
  }
  .name i {
    display: inline-block;
    margin-left: 4px;
    font-style: normal;
    font-size: 11px;
    color: var(--mustard);
  }
  .stack {
    font: 700 15px/1.1 var(--font-ui);
    color: var(--text);
  }
  .acting .plate {
    box-shadow:
      inset 0 0 0 2px var(--neon-mustard),
      0 0 16px rgb(255 196 74 / 0.55);
  }
  .winner .plate {
    background-color: #2e7258;
    box-shadow:
      inset 0 0 0 2px var(--mustard),
      0 0 18px rgb(226 169 59 / 0.5);
  }
  .winner .name {
    color: var(--coaster);
  }
  .folded .plate {
    opacity: 0.5;
  }
</style>
