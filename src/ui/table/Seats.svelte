<!-- Every seat's plate on the rail: name, chips behind, its two cards (turned over at the showdown, or all of them after
     the hand if you chose so), and what it
     put in on this street (or won) as a chip on the plate's inner corner. The dealer button slides from seat to seat. A tap on a plate opens the coach's notes
     on that player. -->
<script lang="ts">
  import {SEAT_NAMES, sweepDelay, table} from '../../app/table.svelte.ts';
  import type {GameState, Street} from '../../model/game.ts';
  import {popIn, popOut, pulse} from '../motion.ts';
  import {chipsToPot, dealDelay, dealtFrom, potToWinner, tossed} from './flights.ts';
  import {money, positionName} from './describe.ts';
  import {PLATE_HEIGHT_PX, type TableGeometry} from './layout.ts';
  import TurnedCard from './TurnedCard.svelte';

  let {
    game,
    geometry,
    dealKey,
    dealtHere,
    pot,
    showHands,
    onseat,
  }: {
    game: GameState;
    geometry: TableGeometry;
    dealKey: number;
    dealtHere: boolean;
    pot: 'middle' | 'paying' | 'paid';
    /** once the pot is paid every hand turns over, folded ones too */
    showHands: boolean;
    onseat: (seat: number) => void;
  } = $props();

  const WORD: Record<string, string> = {fold: 'Fold', check: 'Check', call: 'Call', raise: 'Raise'};
  /** a seat's last move on this street: what its chip says when it put nothing in */
  const lastMove = (seat: number, street: Street) =>
    game.log.findLast((action) => action.seat === seat && action.street === street);
  const allShown = $derived(showHands && !!game.result && pot === 'paid');
  const showsCards = (seat: number) => allShown || (!!game.result?.showdown && !game.seats[seat].folded);
  /** what a seat takes out of the pot */
  const winnings = (seat: number) => (game.result ? game.result.net[seat] + game.seats[seat].total : 0);
  const dealerSpot = $derived(geometry.seats[game.button]);
</script>

{#each game.seats as state, seat (seat)}
  {const spot = $derived(geometry.seats[seat])}
  {const move = $derived(lastMove(seat, game.street))}
  <!-- a won pot counts once it has arrived -->
  {const stack = $derived(state.stack - (pot === 'paid' ? 0 : winnings(seat)))}
  <div
    class={[
      'seat',
      spot.inner,
      {
        top: spot.cardsBelow,
        you: seat === 0,
        folded: state.folded,
        acting: game.turn === seat && !table.settling,
        winner: pot === 'paid' && winnings(seat) > 0,
        out: stack === 0,
      },
    ]}
    data-seat={seat}
    style:left="{spot.x}px"
    style:top="{spot.y}px"
    style:width="{geometry.plateWidth}px"
    style:height="{PLATE_HEIGHT_PX}px"
  >
    <!-- lists of one: a new deal or street swaps the block, and the old one leaves by itself -->
    {#each seat !== 0 && (!state.folded || allShown) ? [dealKey] : [] as key (key)}
      <div class={['cards', {shown: showsCards(seat)}]} style:--turn-delay="{sweepDelay()}ms" out:tossed>
        {#each state.hole as card, i (i)}
          <div
            class="card"
            in:dealtFrom|global={{
              from: geometry.pot,
              delay: state.folded ? 0 : dealDelay(seat, i, game),
              still: !dealtHere,
            }}
          >
            <TurnedCard card={showsCards(seat) ? card : null} delay={sweepDelay() + i * 90} still={!dealtHere} />
          </div>
        {/each}
      </div>
    {/each}
    <button
      class="plate"
      onclick={() => onseat(seat)}
      aria-label="{SEAT_NAMES[seat]}, {money(stack)}{state.folded ? ', folded' : ''}"
    >
      <span class="name">{SEAT_NAMES[seat]}<i>{positionName(seat, game.button, game.players)}</i></span>
      {#key dealKey}
        <span class="stack" {@attach pulse(stack)}>{stack || pot === 'paid' ? money(stack) : 'All in'}</span>
      {/key}
    </button>
    {#each state.bet && !game.result ? [game.street] : [] as street (street)}
      <span class="chip" data-bet={state.bet} in:popIn out:chipsToPot={geometry.pot}>
        <i aria-hidden="true"></i><span {@attach pulse(state.bet)}>{money(state.bet)}</span>
      </span>
    {/each}
    {#if !state.bet && move && !game.result}
      <span class="chip said" in:popIn out:popOut>{WORD[move.type]}</span>
    {/if}
    {#if pot !== 'middle' && winnings(seat)}
      <span class="chip won" in:potToWinner={geometry.pot} out:popOut>
        <i aria-hidden="true"></i>+{money(winnings(seat))}
      </span>
    {/if}
  </div>
{/each}

<span
  class="dealer"
  aria-label="dealer button"
  style:translate="{dealerSpot.x + (dealerSpot.inner === 'right' ? 1 : -1) * (geometry.plateWidth / 2 + 0.5)}px {dealerSpot.y -
    11.5}px"
>
  D
</span>

<style>
  .seat {
    position: absolute;
    translate: -50% -50%;
    z-index: 20;
    transition: top var(--dur-slow) var(--ease-out);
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
  }
  .name i {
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
    transition-delay: var(--turn-delay);
    z-index: 3;
    left: 0;
    translate: 0 0;
  }
  .left .cards.shown {
    left: 100%;
    translate: -100% 0;
  }
  .top .cards.shown {
    top: 34px;
  }
  .shown .card {
    transition-delay: var(--turn-delay);
    width: 31px;
    margin-right: 2px;
  }
  .dealer {
    position: absolute;
    left: -9.5px;
    top: -9.5px;
    z-index: 32;
    width: 19px;
    height: 19px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--coaster);
    color: var(--brick);
    font: 11px var(--font-slab);
    box-shadow:
      inset 0 0 0 1.5px var(--brick),
      0 2px 4px rgb(0 0 0 / 0.6);
    /* the seats' own timing, so it stays with its plate when the whole table moves */
    transition: translate var(--dur-slow) var(--ease-out);
  }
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
  .left .chip {
    right: auto;
    left: -16px;
  }
  /* top plates stand side by side: their bets hang under them, clear of each other */
  .top .chip {
    bottom: -18px;
    left: 50%;
    right: auto;
    translate: -50% 0;
  }
  /* your bet sits over your plate, clear of your cards */
  .you .chip {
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
  .top .chip.won {
    bottom: auto;
    top: -19px;
  }
  .chip.said {
    padding: 0 7px;
    color: var(--text-dim);
    font-weight: 600;
  }
  /* a short screen: the cards stay clear of the plate above, face down or turned over */
  @media (max-height: 700px) {
    .cards {
      top: -8px;
    }
    /* and over the outer end of the plate, clear of the bet before it */
    .left:not(.top) .cards {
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
