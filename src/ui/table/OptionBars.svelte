<!-- The coach's options, best first: a bar of how often balanced play picks each with this hand, and the dollars it gives
     up against the best, in bottle (as good), mustard (behind) or brick (costly). Printed on the coach's card stock. -->
<script lang="ts">
  import type {OptionValue} from '../../model/advice.ts';
  import {dollars} from '../../model/explain.ts';
  import {describeAction, type Spot} from './describe.ts';
  import MoveSwatch from './MoveSwatch.svelte';

  let {
    options,
    spot,
    close,
    costly,
    most = Infinity,
    chartKey = false,
  }: {
    options: OptionValue[];
    spot: Spot;
    /** dollars within which options are as good as equal, and from which one is costly */
    close: number;
    costly: number;
    most?: number;
    /** beside the chart of starting hands: each option wears its ink there */
    chartKey?: boolean;
  } = $props();

  const rows = $derived(
    options.slice(0, most).map((option) => {
      const cost = Math.max(0, options[0].expectedValue - option.expectedValue);
      return {option, cost, tone: cost <= close ? 'close' : cost < costly ? 'behind' : 'costly'};
    }),
  );
</script>

<ol class="odds">
  <li class="oddsHead" aria-hidden="true">
    <span></span><span>How often</span><span class="cost">Cost</span>
  </li>
  {#each rows as { option, cost, tone }, i (i)}
    <li class={{best: i === 0}} data-gap-tone={tone} style:--row-index={i}>
      <span>
        {#if chartKey}<MoveSwatch move={option.action.type} />{/if}
        {describeAction(option.action, spot)}
      </span>
      <span class="rail" role="img" aria-label="{Math.round(option.frequency * 100)}% of the time">
        <span class="fill" style:--share={option.frequency}></span>
      </span>
      <span class="cost">{i === 0 ? 'best' : cost < 0.05 ? 'same' : `−${dollars(cost)}`}</span>
    </li>
  {/each}
</ol>

<style>
  /* one grid for every row, so the labels, bars and costs line up in columns whatever the labels' widths */
  .odds {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: max-content 1fr minmax(5.4ch, max-content);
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
  .rail {
    display: block;
    height: 6px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--ink-black) 12%, transparent);
  }
  .fill {
    display: block;
    width: calc(100% * var(--share));
    height: 100%;
    border-radius: inherit;
    transform-origin: left;
    animation: grow 600ms var(--ease-out) calc(var(--row-index) * 60ms) both;
  }
  /* the card's inks: bottle as good as the pick, mustard behind, brick costly */
  [data-gap-tone='close'] .fill {
    background: var(--bottle);
  }
  [data-gap-tone='behind'] .fill {
    background: var(--mustard);
  }
  [data-gap-tone='costly'] .fill {
    background: var(--brick);
  }
  .cost {
    text-align: right;
  }
  [data-gap-tone='costly'] .cost {
    color: var(--brick);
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
