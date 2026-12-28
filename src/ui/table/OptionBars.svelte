<!-- How often to play each option with this hand, the coach's pick first: a bar and its percent. Balanced play mixes moves
     that are about as good, so nobody can read you. Printed on the coach's card stock. -->
<script lang="ts">
  import type {OptionValue} from '../../model/advice.ts';
  import {percent} from '../../model/explain.ts';
  import {describeAction, type Spot} from './describe.ts';
  import MoveSwatch from './MoveSwatch.svelte';

  let {
    options,
    spot,
    most = Infinity,
    chartKey = false,
  }: {
    options: OptionValue[];
    spot: Spot;
    most?: number;
    /** beside the chart of starting hands: each option wears its ink there */
    chartKey?: boolean;
  } = $props();

  const [pick, ...others] = $derived(options);
  const rows = $derived([pick, ...others.toSorted((a, b) => b.frequency - a.frequency)].slice(0, most));
</script>

<ol class="odds">
  <li class="oddsHead" aria-hidden="true"><span></span><span class="title">How often to play it</span></li>
  {#each rows as { action, frequency }, i (i)}
    <li class={{best: i === 0}} style:--row-index={i}>
      <span>
        {#if chartKey}<MoveSwatch move={action.type} />{/if}
        {describeAction(action, spot)}
      </span>
      <span class="rail" aria-hidden="true"><span class="fill" style:width="{frequency * 100}%"></span></span>
      <span class="value">{percent(frequency)}</span>
    </li>
  {/each}
</ol>

<style>
  /* one grid for every row, so the labels, bars and percents line up in columns whatever the labels' widths */
  .odds {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: max-content 1fr minmax(4ch, max-content);
    column-gap: 10px;
    row-gap: 2px;
  }
  li {
    position: relative;
    isolation: isolate;
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    align-items: center;
    font: 500 15px/1.25 var(--font-ui);
    color: var(--ink-dim);
  }
  .best {
    color: var(--ink-black);
    font-weight: 700;
  }
  /* the pick's row is marked over in mustard, the menu card's one spot color, as a pen would mark a menu */
  .best::before {
    content: '';
    position: absolute;
    inset: -1px -7px;
    z-index: -1;
    border-radius: 5px;
    background: color-mix(in srgb, var(--mustard) 30%, transparent);
  }
  .oddsHead {
    font: 700 12px var(--font-ui);
    letter-spacing: 0.06em;
  }
  .title {
    grid-column: 2 / -1;
    text-align: right;
  }
  .rail {
    height: 10px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--ink-black) 12%, transparent);
  }
  .fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--bottle);
    transform-origin: left;
    animation: grow 600ms var(--ease-out) calc(var(--row-index) * 60ms) both;
  }
  .value {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  @keyframes grow {
    from {
      transform: scaleX(0);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .fill {
      animation: none;
    }
  }
</style>
