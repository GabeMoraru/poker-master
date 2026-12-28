<!-- Everything the coach weighed for the decision in front of you: every option, the pictures behind the pick, the finer
     points, and how sure it can be. -->
<script lang="ts">
  import type {Advice, Picture as PictureData} from '../../model/advice.ts';
  import {dollars} from '../../model/explain.ts';
  import {nameOf} from '../../app/tableState.svelte.ts';
  import ChalkText from '../table/ChalkText.svelte';
  import {describeAction, type Spot} from '../table/describe.ts';
  import MoveSwatch from '../table/MoveSwatch.svelte';
  import OptionBars from '../table/OptionBars.svelte';
  import Picture from '../table/Picture.svelte';
  import {reveal} from '../motion.ts';

  let {advice, spot, pot}: {advice: Advice; spot: Spot; pot: number} = $props();

  const [first, ...rest] = $derived(advice.pictures);
  const headingOf = (picture: PictureData) => {
    switch (picture.kind) {
      case 'win':
        return 'If it goes to showdown';
      case 'bet':
        return `If you ${picture.allIn ? 'go all in' : describeAction(picture.action, spot).toLowerCase()}`;
      case 'hands':
        return 'What they can have';
      case 'outs':
        return 'Cards that help you';
      case 'price':
        return 'The price';
      case 'board':
        return 'Who the board suits';
      case 'range':
        return picture.whose === 'you' ? 'Every hand from your seat' : 'Hands that raise like that';
    }
  };
  const SOURCE = {
    solved: 'Solved for this exact spot.',
    adjusted: 'Adjusted from a solved spot.',
    estimated: 'An estimate: treat close options as equal.',
  } as const;
</script>

{#snippet drawn(picture: PictureData)}
  <h4>{headingOf(picture)}</h4>
  <Picture {picture} labels />
  {#if picture.kind === 'range' && picture.whose === 'you'}
    <p class="small key">
      <span><MoveSwatch move="raise" /> Raise</span>
      <span><MoveSwatch move="call" /> Call or check</span>
      <span><MoveSwatch move="fold" /> Fold</span>
    </p>
  {:else if picture.kind === 'outs'}
    <p class="small">Shortcut: 2% per card that helps, for each card to come.</p>
  {/if}
{/snippet}

<div class="breakdown" {@attach reveal}>
  <section class="menuCard card">
    <h3>{describeAction(advice.best, spot)}</h3>
    <p>
      {#if advice.isCloseCall}<b>Close call.</b>{/if}
      <ChalkText text={advice.why} />
    </p>
    {#if first}{@render drawn(first)}{/if}
    <OptionBars options={advice.options} {spot} {pot} />
  </section>

  {#if advice.exploit}
    <section>
      <h4>Against {nameOf(advice.exploit.seat)}</h4>
      <ul>
        <li><b>{describeAction(advice.exploit.action, spot)}</b>: about {dollars(advice.exploit.gain)} better</li>
        <li>They {advice.exploit.seen}: {advice.exploit.lesson}</li>
      </ul>
    </section>
  {/if}

  {#if rest.length}
    <section class="menuCard card">
      {#each rest as picture (picture)}{@render drawn(picture)}{/each}
    </section>
  {/if}

  {#if advice.details.length}
    <section>
      <h4>The finer points</h4>
      <ul>
        {#each advice.details as detail, i (i)}<li><ChalkText text={detail} /></li>{/each}
      </ul>
    </section>
  {/if}
  <p class="small">{SOURCE[advice.source]}</p>
</div>

<style>
  .breakdown {
    display: grid;
    gap: 18px;
    font-size: 17px;
  }
  .card {
    padding: 18px clamp(15px, 5.4vw, 22px);
    display: grid;
    gap: 8px;
  }
  h3 {
    margin: 0;
    font: 28px/1 var(--font-script);
    color: var(--brick);
  }
  h4 {
    margin: 0 0 6px;
    font: 20px var(--font-slab);
    color: var(--mustard);
  }
  .card h4 {
    margin: 8px 0 0;
    color: var(--ink-black);
  }
  .card h4:first-child {
    margin-top: 0;
  }
  p {
    margin: 0;
  }
  .small {
    font-size: 15px;
    color: var(--text-dim);
  }
  .card .small {
    color: var(--ink-dim);
  }
  .key {
    display: flex;
    gap: 14px;
  }
  ul {
    margin: 0;
    padding-left: 18px;
    display: grid;
    gap: 6px;
  }
</style>
