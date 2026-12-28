<!-- Everything the coach weighed for the decision in front of you: every option, the pictures behind the pick, the finer
     points, and how sure it can be. -->
<script lang="ts">
  import {closeCall, type Advice, type Picture as PictureData} from '../../model/advice.ts';
  import {dollars, percent} from '../../model/explain.ts';
  import {nameOf} from '../../app/tableState.svelte.ts';
  import {costlyFrom} from '../../app/yourMove.svelte.ts';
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
        return `If you ${describeAction(picture.action, spot).replace(/^./, (c) => c.toLowerCase())}`;
      case 'hands':
        return 'What they can have';
      case 'outs':
        return 'Cards that help you';
      case 'range':
        return picture.whose === 'you' ? 'Every hand from your seat' : 'Hands that raise like that';
    }
  };
  const SOURCE = {
    solved: 'Solved for this exact spot, hand against hand.',
    adjusted: 'From a solved strategy, adjusted to these sizes.',
    estimated: 'An estimate: several players, uneven stacks or an unusual line, so treat close options as close.',
  } as const;
</script>

{#snippet drawn(picture: PictureData)}
  <h4>{headingOf(picture)}</h4>
  <Picture {picture} labels />
  {#if picture.kind === 'range'}
    <p class="small">
      {#if picture.whose === 'you'}<MoveSwatch move="raise" /> raise, <MoveSwatch move="call" /> call or check, <MoveSwatch
          move="fold"
        /> fold. Yours is ringed.{/if}
      Suited hands (s) are above the pairs, offsuit (o) below.
    </p>
  {:else if picture.kind === 'outs'}
    <p class="small">Shortcut at the table: roughly 2% per card, for each card still to come.</p>
  {:else if picture.kind === 'bet' && (picture.winsCalled ?? 0) < 0.5}
    <p class="small">With no other way to win, it profits once {percent(picture.foldsNeeded)} fold.</p>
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
    <OptionBars options={advice.options} {spot} close={closeCall(pot)} costly={costlyFrom(pot)} />
    <p class="small">
      How often: balanced play mixes moves, so nobody can read you. Cost: dollars given up on average against the best.
    </p>
  </section>

  {#if advice.exploit}
    <section>
      <h4>Against {nameOf(advice.exploit.seat)}</h4>
      <p>
        <b>{describeAction(advice.exploit.action, spot)}</b> earns about {dollars(advice.exploit.gain)} more. {nameOf(
          advice.exploit.seat,
        )}
        <ChalkText text={advice.exploit.text} />
      </p>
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
  ul {
    margin: 0;
    padding-left: 18px;
    display: grid;
    gap: 6px;
  }
</style>
