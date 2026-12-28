<!-- A seat's two cards: face down on the plate, turned over or mucked when its turn comes at the showdown (or all of them
     turned over after the hand, if you chose so). -->
<script lang="ts">
  import {HUMAN, table} from '../../app/tableState.svelte.ts';
  import type {GameState} from '../../model/game.ts';
  import {muckedSeats, showdownOrder} from '../../model/showdown.ts';
  import {screenChangeMs} from '../../lib/motion.ts';
  import {dealDelay, dealtFrom, mucked, tossed} from './flights.ts';
  import type {TableGeometry} from './layout.ts';
  import TurnedCard from './TurnedCard.svelte';

  let {
    game,
    geometry,
    seat,
    showHands,
  }: {
    game: GameState;
    geometry: TableGeometry;
    seat: number;
    /** once the pot is paid every hand turns over, folded ones too */
    showHands: boolean;
  } = $props();

  const state = $derived(game.seats[seat]);
  const spot = $derived(geometry.seats[seat]);
  const allShown = $derived(showHands && !!game.result && table.pot === 'paid');
  const beaten = $derived(muckedSeats(game, table.handsTurned).includes(seat));
  const gone = $derived(state.folded || beaten);
  /** back at a hand in progress its cards lie in place; folded ones still come back out of the muck */
  const still = $derived(gone ? screenChangeMs() > 0 : !table.dealtHere);
  const shown = $derived(
    allShown ||
      showdownOrder(game)
        .slice(0, table.handsTurned)
        .some((turn) => turn.seat === seat && turn.shows),
  );
  const leave = (cards: Element) =>
    (state.folded && !game.result) || (beaten && table.pot === 'middle') ? mucked(cards, geometry.muck) : tossed(cards);
</script>

<!-- lists of one: a new deal or street swaps the block, and the old one leaves by itself -->
{#each seat !== HUMAN && (!gone || allShown) ? [table.dealsSoFar] : [] as key (key)}
  <div class={['cards', spot.inner, {top: spot.cardsBelow, shown}]} out:leave>
    {#each state.hole as card, i (i)}
      <div
        class="card"
        in:dealtFrom|global={{
          from: gone ? geometry.muck : geometry.pot,
          delay: gone ? 0 : dealDelay(seat, i, game),
          still,
        }}
      >
        <TurnedCard card={shown ? card : null} delay={i * 90} {still} />
      </div>
    {/each}
  </div>
{/each}

<style>
  .cards {
    position: absolute;
    z-index: 0;
    left: 50%;
    top: -15px;
    width: 38px;
    translate: -50% 0;
    display: flex;
    /* a side is always left plus translate, never right: it slides as they grow */
    transition:
      left var(--dur-base) var(--ease-out),
      translate var(--dur-base) var(--ease-out),
      width var(--dur-base) var(--ease-out),
      top var(--dur-base) var(--ease-out),
      z-index 0s;
  }
  .card {
    width: 23px;
    flex: none;
    margin-right: -6px;
    transition:
      width var(--dur-base) var(--ease-out),
      margin var(--dur-base) var(--ease-out);
  }
  /* turned over they grow, in front of the plate's top edge, so the ranks can be read */
  .cards.shown {
    top: -40px;
    width: 64px;
    z-index: 3;
    left: 0;
    translate: 0 0;
  }
  .cards.left.shown {
    left: 100%;
    translate: -100% 0;
  }
  .cards.top.shown {
    top: 34px;
  }
  .shown .card {
    width: 31px;
    margin-right: 2px;
  }
  /* a short screen: the cards stay clear of the plate above, face down or turned over */
  @media (max-height: 700px) {
    .cards {
      top: -8px;
    }
    /* and over the outer end of the plate, clear of the bet before it */
    .cards.left:not(.top) {
      left: calc(100% - 2px);
      translate: -100% 0;
    }
    .cards.shown {
      top: -30px;
      width: 52px;
    }
    .shown .card {
      width: 25px;
    }
  }
</style>
