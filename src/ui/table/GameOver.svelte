<!-- How the game ended, over the whole table: you have everyone's chips, or none are left in front of you. -->
<script lang="ts">
  import type {GameState} from '../../model/game.ts';
  import {HUMAN} from '../../app/tableState.svelte.ts';
  import {fadeOut, popIn, rise} from '../motion.ts';
  import Neon from '../parts/Neon.svelte';
  import {money} from './describe.ts';

  let {game, won, onnew, onhome}: {game: GameState; won: boolean; onnew: () => void; onhome: () => void} = $props();

  const hands = $derived(`${game.handNumber} ${game.handNumber === 1 ? 'hand' : 'hands'}`);
</script>

<div class="gameOver" id="gameOver" data-won={won} in:rise={{y: 0}} out:fadeOut>
  <div class="sign" in:popIn={{delay: 120}}>
    <Neon text={won ? 'You win!' : 'Busted'} tone={won ? 'mustard' : 'pink'} size={64} />
  </div>
  <p role="status">
    {#if won}
      Everyone else is out of money. You have all {money(game.seats[HUMAN].stack)} on the table after {hands}.
    {:else}
      You are out of money after {hands}.
    {/if}
  </p>
  <button class="coasterButton primary" id="playAgain" onclick={onnew}>New game</button>
  <button class="coasterButton" id="leaveGame" onclick={onhome}>Home</button>
</div>

<style>
  .gameOver {
    position: absolute;
    inset: 0;
    z-index: 1700;
    display: grid;
    align-content: center;
    justify-items: center;
    gap: 14px;
    padding: calc(var(--safe-top) + 24px) 24px calc(var(--safe-bottom) + 24px);
    background: rgb(16 9 5 / 0.9);
  }
  .sign {
    rotate: -4deg;
  }
  p {
    margin: 6px 0 12px;
    max-width: 280px;
    text-align: center;
    text-wrap: balance;
    font: 500 19px/1.3 var(--font-ui);
    color: var(--text);
  }
  button {
    width: min(100%, 240px);
  }
</style>
