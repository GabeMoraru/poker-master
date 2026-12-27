<!-- A card's printed face on a 100×140 box: one big woodtype index and one big pip, readable at the size of an
     opponent's hand on a phone. -->
<script lang="ts">
  import {isRed, rankLabel, rankOf, suitOf, type Card} from '../../model/cards.ts';

  let {card}: {card: Card} = $props();
  const suit = $derived(suitOf(card));
  const label = $derived(rankLabel(rankOf(card)));
</script>

<svg class="face" viewBox="0 0 100 140" aria-hidden="true">
  <rect x="0.5" y="0.5" width="99" height="139" rx="9" class="stock" />
  <rect x="5" y="5" width="90" height="130" rx="6" class={['frame', {red: isRed(suit)}]} />
  <g class={['ink', {red: isRed(suit)}]}>
    <text x="13" y="59" textLength={label === '10' ? 54 : undefined} lengthAdjust="spacingAndGlyphs">{label}</text>
    <use href="#suit-{suit}" x="35" y="70" width="54" height="54" />
  </g>
</svg>

<style>
  .face {
    display: block;
    width: 100%;
    height: 100%;
  }
  .stock {
    fill: var(--card-stock);
  }
  .frame {
    fill: none;
    stroke: var(--ink-black);
    stroke-width: 0.8;
    opacity: 0.35;
  }
  .frame.red {
    stroke: var(--ink-red);
  }
  .ink {
    fill: var(--ink-black);
  }
  .ink.red {
    fill: var(--ink-red);
  }
  text {
    font: 58px var(--font-slab);
  }
</style>
