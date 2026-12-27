<!-- The strip over the table: the menu token, your winnings this game with the hand's number, and the neon sign that
     switches the coach between Off, Hints and Optimal. -->
<script lang="ts">
  import {LEARNING_LABEL, nextLearningMode, settings} from '../../app/settings.svelte.ts';
  import {pulse} from '../motion.ts';
  import Neon from '../parts/Neon.svelte';
  import {signedMoney} from './describe.ts';
  import {HEADER_GAP_UNDER_STATUS_BAR_PX, HEADER_ROW_PX} from './layout.ts';

  let {winnings, handNumber, onmenu}: {winnings: number; handNumber: number; onmenu: () => void} = $props();
</script>

<header
  class="header"
  style:--header-gap-under-status-bar="{HEADER_GAP_UNDER_STATUS_BAR_PX}px"
  style:--header-row="{HEADER_ROW_PX}px"
>
  <button class="token" id="menu" aria-label="Menu" onclick={onmenu}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 7.5h14M5 12h14M5 16.5h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
    </svg>
  </button>

  <p class="winnings" id="winnings" aria-label="{signedMoney(winnings) || '$0'} this game, hand {handNumber}">
    <b class={{up: winnings > 0, down: winnings < 0}} {@attach pulse(winnings)}>{signedMoney(winnings)}</b>
    <span {@attach pulse(handNumber)}>Hand {handNumber}</span>
  </p>

  <button
    class="neonSwitch"
    id="learning"
    data-mode={settings.learning}
    aria-label="Coach: {LEARNING_LABEL[settings.learning]}. Tap to change."
    onclick={nextLearningMode}
  >
    <Neon
      text={settings.learning === 'off' ? 'Coach' : LEARNING_LABEL[settings.learning]}
      lit={settings.learning !== 'off'}
      tone={settings.learning === 'optimal' ? 'mustard' : 'pink'}
    />
  </button>
</header>

<style>
  .header {
    position: absolute;
    inset: 0 0 auto;
    /* the gap under the status bar and Dynamic Island, then the row: from layout.ts */
    padding: calc(var(--safe-top) + var(--header-gap-under-status-bar)) 10px 0;
    height: calc(var(--safe-top) + var(--header-gap-under-status-bar) + var(--header-row));
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 6px;
    z-index: 1500;
    pointer-events: none;
    background: linear-gradient(rgb(16 9 5 / 0.85), rgb(16 9 5 / 0));
  }
  .header button {
    pointer-events: auto;
  }
  .header > :global(.token) {
    justify-self: start;
  }
  .winnings {
    margin: 0;
    display: grid;
    justify-items: center;
    line-height: 1;
  }
  .winnings b {
    font: 25px/1 var(--font-slab);
    color: var(--coaster);
  }
  .winnings .up {
    color: var(--chalk-green);
  }
  .winnings .down {
    color: var(--chalk-red);
  }
  .winnings span {
    margin-top: 5px;
    font: 600 13px/1 var(--font-ui);
    letter-spacing: 0.08em;
    color: var(--text-dim);
  }
  /* the sign's words shrink with a narrow screen so "Optimal", its longest word, sits clear of both screws */
  .neonSwitch :global(.neon) {
    font-size: clamp(18px, 5.5vw, 23px) !important;
  }
  .neonSwitch {
    appearance: none;
    border: 0;
    padding: 0;
    /* fixed: the sign's words change length, the winnings must not shift */
    width: clamp(88px, 27vw, 108px);
    justify-self: end;
    /* the sign hangs on a dark backing board with two brass screws */
    border-radius: 10px;
    background:
      radial-gradient(circle at 7px 50%, #c99a4a 0 1.6px, transparent 2.2px),
      radial-gradient(circle at calc(100% - 7px) 50%, #c99a4a 0 1.6px, transparent 2.2px),
      linear-gradient(rgb(20 12 7 / 0.92), rgb(12 7 4 / 0.92));
    box-shadow:
      inset 0 0 0 1px rgb(255 220 170 / 0.12),
      0 4px 10px -4px rgb(0 0 0 / 0.8);
    height: 46px;
    display: grid;
    place-items: center;
  }
</style>
