<!-- The coach's options, best first: a bar of what each wins on average from here, green, or loses, striped brick to the
     left of nothing. Folding is that nothing. Printed on the coach's card stock. -->
<script lang="ts">
  import type {OptionValue} from '../../model/advice.ts';
  import {dollars} from '../../model/explain.ts';
  import {describeAction, type Spot} from './describe.ts';
  import MoveSwatch from './MoveSwatch.svelte';

  let {
    options,
    spot,
    pot,
    most = Infinity,
    chartKey = false,
  }: {
    options: OptionValue[];
    spot: Spot;
    pot: number;
    most?: number;
    /** beside the chart of starting hands: each option wears its ink there */
    chartKey?: boolean;
  } = $props();

  /** a full bar is never less than this share of the pot, so pennies look like pennies */
  const LEAST_POT_SHARE = 0.25;

  // before the flop the pick can be worth a few cents less than the next: they are as good as equal, and shown so
  const values = $derived(
    options.slice(0, most).map(({expectedValue}) => {
      const cents = Math.round(Math.min(expectedValue, options[0].expectedValue) * 10) / 10;
      return cents || 0;
    }),
  );
  const full = $derived(Math.max(...values, LEAST_POT_SHARE * pot));
  /** how much of the scale lies left of nothing: a loss past the longest win is cut there, its number says the rest */
  const below = $derived(Math.min(full, Math.max(0, ...values.map((value) => -value))));
  const share = (value: number) => (Math.min(full, Math.abs(value)) / (full + below)) * 100;
  const zero = $derived((below / (full + below)) * 100);
</script>

<ol class="odds">
  <li class="oddsHead" aria-hidden="true"><span></span><span class="title">Wins on average</span></li>
  {#each values as value, i (i)}
    <li class={{best: i === 0}} data-value={value} style:--row-index={i}>
      <span>
        {#if chartKey}<MoveSwatch move={options[i].action.type} />{/if}
        {describeAction(options[i].action, spot)}
      </span>
      <span class="rail" aria-hidden="true">
        <span
          class={['fill', {loses: value < 0}]}
          style:left="{value < 0 ? zero - share(value) : zero}%"
          style:width="{share(value)}%"
        ></span>
        <span class="zero" style:left="{zero}%"></span>
      </span>
      <span class="value">{value < 0 ? '−' : value ? '+' : ''}{dollars(Math.abs(value))}</span>
    </li>
  {/each}
</ol>

<style>
  /* one grid for every row, so the labels, bars and values line up in columns whatever the labels' widths */
  .odds {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: max-content 1fr minmax(5ch, max-content);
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
    position: relative;
    height: 10px;
  }
  .fill {
    position: absolute;
    inset-block: 0;
    border-radius: 0 3px 3px 0;
    background: var(--bottle);
    transform-origin: left;
    animation: grow 600ms var(--ease-out) calc(var(--row-index) * 60ms) both;
  }
  /* striped too, so red and green are never told apart by color alone */
  .loses {
    border-radius: 3px 0 0 3px;
    background: repeating-linear-gradient(
      135deg,
      var(--brick) 0 3px,
      color-mix(in srgb, var(--brick) 55%, var(--card-stock)) 3px 5px
    );
    transform-origin: right;
  }
  /* nothing won, nothing lost: one line down through every row */
  .zero {
    position: absolute;
    inset-block: -6px;
    width: 1.5px;
    margin-left: -0.75px;
    background: color-mix(in srgb, var(--ink-black) 45%, transparent);
  }
  li:last-child .zero {
    bottom: 0;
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
