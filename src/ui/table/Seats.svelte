<!-- Every seat's plate on the rail: name, chips behind, its two cards (turned over at the showdown), the dealer button,
     and what it put in on this street as a chip on the plate's inner corner. A tap on a plate opens the coach's notes
     on that player. -->
<script lang="ts">
  import {SEAT_NAMES} from '../../app/table.svelte.ts';
  import type {GameState, Street} from '../../model/game.ts';
  import {pulse, popIn} from '../motion.ts';
  import {chipsToPot, dealtFrom, tossed} from './flights.ts';
  import {money, positionName} from './describe.ts';
  import {PLATE_HEIGHT_PX, type TableGeometry} from './layout.ts';
  import TurnedCard from './TurnedCard.svelte';

  let {
    game,
    geometry,
    dealKey,
    onseat,
  }: {game: GameState; geometry: TableGeometry; dealKey: number; onseat: (seat: number) => void} = $props();

  const WORD: Record<string, string> = {fold: 'Fold', check: 'Check', call: 'Call', raise: 'Raise'};
  /** a seat's last move on this street: what its chip says when it put nothing in */
  const lastMove = (seat: number, street: Street) =>
    game.log.findLast((action) => action.seat === seat && action.street === street);
  const showsCards = (seat: number) => !!game.result?.showdown && !game.seats[seat].folded;
  const won = (seat: number) => !!game.result?.pots.some((pot) => pot.winners.includes(seat));
  /** cards go out one at a time from the seat after the button, twice round */
  const dealDelay = (seat: number, card: number) =>
    ((((seat - game.button - 1 + game.players) % game.players) + card * game.players) * 640) / (2 * game.players);
</script>

{#each game.seats as state, seat (`${dealKey}-${seat}`)}
  {const spot = $derived(geometry.seats[seat])}
  {const move = $derived(lastMove(seat, game.street))}
  <div
    class={[
      'seat',
      spot.inner,
      {
        top: spot.cardsBelow,
        you: seat === 0,
        folded: state.folded,
        acting: game.turn === seat,
        winner: won(seat),
        out: state.stack === 0,
      },
    ]}
    data-seat={seat}
    style:left="{spot.x}px"
    style:top="{spot.y}px"
    style:width="{geometry.plateWidth}px"
    style:height="{PLATE_HEIGHT_PX}px"
  >
    {#if seat !== 0 && !state.folded}
      <div class={['cards', {shown: showsCards(seat)}]} out:tossed>
        {#each state.hole as card, i (i)}
          <div class="card" in:dealtFrom|global={{to: geometry.pot, delay: dealDelay(seat, i)}}>
            <TurnedCard card={showsCards(seat) ? card : null} delay={i * 90} />
          </div>
        {/each}
      </div>
    {/if}
    <button
      class="plate"
      onclick={() => onseat(seat)}
      aria-label="{SEAT_NAMES[seat]}, {money(state.stack)}{state.folded ? ', folded' : ''}"
    >
      <span class="name">{SEAT_NAMES[seat]}<i>{positionName(seat, game.button, game.players)}</i></span>
      <span class="stack" {@attach pulse(state.stack)}>
        {state.stack || game.result ? money(state.stack) : 'All in'}
      </span>
    </button>
    {#if game.button === seat}<span class="dealer" aria-label="dealer button" in:popIn>D</span>{/if}
    {#if state.bet && !game.result}
      {#key game.street}
        <span class="chip" data-bet={state.bet} in:popIn|global out:chipsToPot|global={geometry.pot}>
          <i aria-hidden="true"></i><span {@attach pulse(state.bet)}>{money(state.bet)}</span>
        </span>
      {/key}
    {:else if move && move.type !== 'raise' && move.type !== 'call' && !game.result}
      <span class="chip said" in:popIn>{WORD[move.type]}</span>
    {/if}
  </div>
{/each}

<style>
  .seat {
    position: absolute;
    translate: -50% -50%;
    z-index: 20;
    transition: top var(--dur-slow) var(--ease-out);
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
    background: linear-gradient(rgb(46 29 17 / 0.97), rgb(25 15 9 / 0.97));
    box-shadow:
      inset 0 0 0 1.5px rgb(226 169 59 / 0.28),
      0 5px 10px -4px rgb(0 0 0 / 0.85);
    transition:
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
    background: linear-gradient(#2e7258, var(--bottle-deep));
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
    left: 50%;
    top: -15px;
    width: 38px;
    translate: -50% 0;
    display: flex;
    transition:
      width var(--dur-base) var(--ease-out),
      top var(--dur-base) var(--ease-out);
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
  }
  .cards.shown {
    left: 0;
    translate: none;
  }
  .left .cards.shown {
    left: auto;
    right: 0;
  }
  .top .cards.shown {
    top: 34px;
  }
  .shown .card {
    width: 31px;
    margin-right: 2px;
  }
  .dealer {
    position: absolute;
    top: -3px;
    right: -10px;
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
  }
  .left .dealer {
    right: auto;
    left: -10px;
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
      left: auto;
      right: 2px;
      translate: none;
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
