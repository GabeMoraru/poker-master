<!-- Your moves: fold, check or call, and bet or raise, under a row that sets the bet's size (common sizes, and − and +
     to the next amount players put out: chips.ts). In Optimal mode the size starts at the coach's and its move is ringed in
     neon mustard. Once you have folded, the bar offers to skip to the end of the hand; while every hand lies open after
     it, to continue. -->
<script lang="ts">
  import {nextChips, roundToChips} from '../../model/chips.ts';
  import {BIG_BLIND, type Action, type LegalActions, type Street} from '../../model/game.ts';
  import {popIn, popOut, pulse, rise} from '../motion.ts';
  import {describeAction, money} from './describe.ts';
  import {MOVE_ROW_PX, SIZE_ROW_PX} from './layout.ts';

  let {
    legal,
    players,
    street,
    pot,
    toMatch,
    limpers,
    recommended,
    onact,
    onskip,
    oncontinue,
  }: {
    /** null when it is not your turn */
    legal: LegalActions | null;
    players: number;
    street: Street;
    pot: number;
    toMatch: number;
    /** players who only called the big blind: an opening raise grows by a blind for each */
    limpers: number;
    recommended: Action | null;
    onact: (action: Action) => void;
    /** set once you are out of the hand */
    onskip: (() => void) | null;
    /** set while everyone's cards lie open after a hand */
    oncontinue: (() => void) | null;
  } = $props();

  const raise = $derived(legal?.raise ?? null);
  const facingBet = $derived(toMatch > 0);
  const clampTo = (to: number) => Math.min(raise!.max, Math.max(raise!.min, to));
  const chipsTo = (to: number) => clampTo(roundToChips(to, raise!.min));

  const opening = $derived(street === 'preflop' && toMatch === BIG_BLIND);
  const sizes = $derived.by((): {label: string; to: number}[] => {
    if (!raise) return [];
    const listed = opening
      ? (players === 2 ? [2.5, 3, 4] : [5, 6, 7.5]).map((blinds) => {
          const to = chipsTo((blinds + limpers) * BIG_BLIND);
          return {label: money(to), to};
        })
      : facingBet
        ? [2.5, 3, 4].map((times) => ({label: `${times}×`, to: chipsTo(times * toMatch)}))
        : [
            {label: '⅓', to: chipsTo(pot / 3)},
            {label: '⅔', to: chipsTo((pot * 2) / 3)},
            {label: 'Pot', to: chipsTo(pot)},
          ];
    const short = listed.filter(({to}, i) => to < raise.max && listed.findIndex((size) => size.to === to) === i);
    return [...short, {label: 'All in', to: raise.max}];
  });

  /** the size you set, until the next decision */
  let chosen = $state<number | null>(null);
  $effect(() => {
    void legal;
    chosen = null;
  });
  const amount = $derived.by(() => {
    if (!raise) return 0;
    if (chosen !== null) return chosen;
    if (recommended?.type === 'raise') return clampTo(recommended.to);
    return sizes[Math.min(opening ? 0 : 1, sizes.length - 1)].to;
  });
  const nudge = (direction: 1 | -1) => (chosen = clampTo(nextChips(amount, direction)));
  const isPick = (type: Action['type']) => recommended?.type === type;
</script>

<!-- a list of one: each decision has a bar of its own, so up again at once (a new game) one leaves as the next comes -->
{#each legal ? [legal] : [] as decision (decision)}
  <div class="bar" in:rise={{y: 10}} out:rise={{y: 10, duration: 150}}>
    {#if raise}
      <div class="sizes" style:height="{SIZE_ROW_PX}px" role="group" aria-label="Bet size">
        <button
          class="step"
          id="sizeDown"
          aria-label="Smaller"
          disabled={amount <= raise.min}
          onclick={() => nudge(-1)}
        >
          −
        </button>
        {#each sizes as size (size.label)}
          <button class="size" data-to={size.to} aria-pressed={amount === size.to} onclick={() => (chosen = size.to)}>
            {size.label}
          </button>
        {/each}
        <button class="step" id="sizeUp" aria-label="Bigger" disabled={amount >= raise.max} onclick={() => nudge(1)}>
          +
        </button>
      </div>
    {/if}
    <div class="moves" style:height="{MOVE_ROW_PX}px">
      {#if !decision.canCheck}
        <button class={['coasterButton move', {pick: isPick('fold')}]} id="fold" onclick={() => onact({type: 'fold'})}>
          Fold
        </button>
      {/if}
      {#if decision.canCheck}
        <button
          class={['coasterButton move', {pick: isPick('check')}]}
          id="check"
          onclick={() => onact({type: 'check'})}
        >
          Check
        </button>
      {:else}
        <button class={['coasterButton move', {pick: isPick('call')}]} id="call" onclick={() => onact({type: 'call'})}>
          Call {money(decision.callAmount)}
        </button>
      {/if}
      {#if raise}
        <button
          class={['coasterButton primary move wide', {pick: isPick('raise')}]}
          id="raise"
          data-to={amount}
          onclick={() => onact({type: 'raise', to: amount})}
        >
          <span {@attach pulse(amount)}>
            {describeAction({type: 'raise', to: amount}, {facingBet, most: raise.max}).replace('Raise to', 'Raise')}
          </span>
        </button>
      {/if}
    </div>
  </div>
{/each}
{#if !legal && onskip}
  <div class="skip" in:popIn out:popOut>
    <button class="coasterButton" id="skip" onclick={onskip}>Skip to the end</button>
  </div>
{:else if !legal && oncontinue}
  <div class="skip" in:popIn out:popOut>
    <button class="coasterButton primary" id="continue" onclick={oncontinue}>Continue</button>
  </div>
{/if}

<style>
  .bar {
    position: absolute;
    inset: 0;
    padding: 0 10px;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 8px;
  }
  .sizes {
    display: flex;
    gap: 6px;
  }
  .sizes button {
    appearance: none;
    border: 0;
    border-radius: 10px;
    background: rgb(20 11 6 / 0.82);
    box-shadow: inset 0 0 0 1px rgb(246 236 214 / 0.2);
    color: var(--text);
    font: 600 17px var(--font-ui);
    transition:
      scale var(--dur-fast) var(--ease-out),
      background-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out),
      opacity var(--dur-fast) var(--ease-out);
  }
  .size {
    flex: 1;
    min-width: 0;
    padding: 0;
    white-space: nowrap;
  }
  .size[aria-pressed='true'] {
    background: var(--mustard);
    color: var(--ink-black);
  }
  .step {
    width: 44px;
    flex: none;
    padding: 0;
    font-size: 24px !important;
  }
  .step:disabled {
    opacity: 0.4;
  }
  .moves {
    display: flex;
    gap: 8px;
  }
  .move {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0 6px;
    letter-spacing: 0;
    font-size: clamp(16px, 4.8vw, 19px);
  }
  /* the shortest word gives its room to the amounts */
  #fold {
    flex: 0.8;
  }
  .move span {
    display: inline-block;
  }
  .wide {
    flex: 1.35;
  }
  /* the coach's move, ringed like the sign that names it */
  .move:not(:focus-visible) {
    outline: 3px solid transparent;
    outline-offset: 1px;
    transition:
      scale var(--dur-fast) var(--ease-out),
      outline-color var(--dur-base) var(--ease-out);
  }
  .move.pick:not(:focus-visible) {
    outline-color: var(--neon-mustard);
  }
  .skip {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
  }
</style>
