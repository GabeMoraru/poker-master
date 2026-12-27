<!-- What a seat put in on this street, its last move, or what it won: chips and a tag on the plate's inner corner. -->
<script lang="ts">
  import {untrack} from 'svelte';
  import {HUMAN, table} from '../../app/tableState.svelte.ts';
  import type {GameState} from '../../model/game.ts';
  import {muckedSeats} from '../../model/showdown.ts';
  import {play} from '../../app/sound.ts';
  import {popIn, popOut, pulse} from '../motion.ts';
  import {chipCount, chipsFor, stacked} from './chips.ts';
  import Chips from './Chips.svelte';
  import {money} from './describe.ts';
  import {BET_MS, betOut, chipsToPot, potToWinner} from './flights.ts';
  import type {TableGeometry} from './layout.ts';

  let {
    game,
    geometry,
    seat,
    winnings,
  }: {
    game: GameState;
    geometry: TableGeometry;
    seat: number;
    /** what the seat takes out of the pot */
    winnings: number;
  } = $props();

  const CHIP_PX = 18;
  /** one tall column clear of the plate's text; yours are two short ones, under the bet of the seat above */
  const pile = (amount: number) => (seat === HUMAN ? stacked(chipsFor(amount), 6, 2) : stacked(chipsFor(amount), 9, 1));
  const WORD: Record<string, string> = {fold: 'Fold', check: 'Check', call: 'Call', raise: 'Raise'};
  const state = $derived(game.seats[seat]);
  const spot = $derived(geometry.seats[seat]);
  /** its last move on this street: what the chip says when it put nothing in */
  const move = $derived(game.log.findLast((action) => action.seat === seat && action.street === game.street));
  const mucked = $derived(muckedSeats(game, table.handsTurned).includes(seat));
  const place = $derived(['chip', spot.inner, {top: spot.cardsBelow, you: seat === HUMAN}]);
  /** where its chips come from: your stack, or an opponent's plate */
  const source = $derived(seat === HUMAN ? geometry.yourStack : spot);

  // what you hear as you see it: chips put in, a knock for a check, cards slid away
  let heard = untrack(() => ({bet: state.bet, moves: game.log.length}));
  $effect(() => {
    const now = {bet: state.bet, moves: game.log.length};
    if (now.bet > heard.bet && !game.result)
      play('chip', {delay: BET_MS * 0.7, times: chipCount(chipsFor(now.bet - heard.bet))});
    const last = game.log.at(-1);
    if (now.moves > heard.moves && last?.seat === seat) {
      if (last.type === 'check') play('knock');
      if (last.type === 'fold') play('slide');
    }
    heard = now;
  });
</script>

{#each state.bet && !game.result ? [game.street] : [] as street (street)}
  <span class={place} data-bet={state.bet} in:betOut={source} out:chipsToPot={geometry.pot} {@attach pulse(state.bet)}>
    <Chips columns={pile(state.bet)} width={CHIP_PX} /><span>{money(state.bet)}</span>
  </span>
{/each}
{#if !state.bet && move && !game.result}
  <span class={[place, 'said']} in:popIn out:popOut {@attach pulse(move.type)}>{WORD[move.type]}</span>
{/if}
{#if mucked && table.pot === 'middle'}
  <span class={[place, 'said']} in:popIn out:popOut>Muck</span>
{/if}
{#if table.pot !== 'middle' && winnings}
  <span class={[place, 'won']} in:potToWinner={geometry.pot} out:popOut>
    <Chips columns={pile(winnings)} width={CHIP_PX} />+{money(winnings)}
  </span>
{/if}

<style>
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
  .chip.left {
    right: auto;
    left: -16px;
  }
  /* top plates stand side by side: their bets hang under them, clear of each other */
  .chip.top {
    bottom: -18px;
    left: 50%;
    right: auto;
    translate: -50% 0;
  }
  /* your bet sits over your plate, clear of your cards */
  .chip.you {
    bottom: auto;
    top: -14px;
    right: 4px;
  }
  /* the chips stand on the felt, at the end nearest the pot */
  .chip :global(.chips) {
    align-self: flex-end;
    margin-bottom: 2px;
  }
  .chip.right {
    flex-direction: row-reverse;
    padding: 0 3px 0 7px;
  }
  /* the pot, once it is won: clear of the stack it adds to and of the cards turned over */
  .chip.won {
    z-index: 4;
    bottom: -19px;
    background: var(--bottle-deep);
  }
  .chip.top.won {
    bottom: auto;
    top: -19px;
  }
  .chip.said {
    padding: 0 7px;
    color: var(--text-dim);
    font-weight: 600;
  }
</style>
