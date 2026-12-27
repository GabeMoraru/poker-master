<!-- Everything the coach weighed for the decision in front of you: every option, the numbers behind the pick, the finer
     points, and how sure it can be. -->
<script lang="ts">
  import {closeCall, type Advice} from '../../model/advice.ts';
  import {dollars, percent} from '../../model/explain.ts';
  import {SEAT_NAMES} from '../../app/tableState.svelte.ts';
  import {costlyFrom} from '../../app/yourMove.svelte.ts';
  import ChalkText from '../table/ChalkText.svelte';
  import {describeAction, type Spot} from '../table/describe.ts';
  import OptionBars from '../table/OptionBars.svelte';
  import {reveal} from '../motion.ts';

  let {advice, spot, pot}: {advice: Advice; spot: Spot; pot: number} = $props();

  const numbers = $derived(
    (
      [
        ['You win at showdown', advice.numbers.equity],
        ['You need, to call', advice.numbers.potOdds],
        ['They fold to your bet', advice.numbers.foldChance],
        ['Folds a pure bluff needs', advice.numbers.foldsNeeded],
        ['You win when called', advice.numbers.equityWhenCalled],
      ] as const
    ).filter((row): row is readonly [(typeof row)[0], number] => row[1] !== null),
  );
  const SOURCE = {
    solved: 'Solved for this exact spot, hand against hand.',
    adjusted: 'From a solved strategy, adjusted to these sizes.',
    estimated: 'An estimate: several players or an unusual line, so treat close options as close.',
  } as const;
</script>

<div class="breakdown" {@attach reveal}>
  <section class="menuCard card">
    <h3>{describeAction(advice.best, spot)}</h3>
    <p><ChalkText text={advice.why} /></p>
    <OptionBars options={advice.options} {spot} close={closeCall(pot)} costly={costlyFrom(pot)} />
    <p class="small">
      How often: balanced play mixes moves, so nobody can read you. Cost: dollars given up on average against the best.
    </p>
  </section>

  {#if advice.exploit}
    <section>
      <h4>Against {SEAT_NAMES[advice.exploit.seat]}</h4>
      <p>
        <b>{describeAction(advice.exploit.action, spot)}</b> earns about {dollars(advice.exploit.gain)} more. {SEAT_NAMES[
          advice.exploit.seat
        ]}
        <ChalkText text={advice.exploit.text} />
      </p>
    </section>
  {/if}

  {#if numbers.length}
    <section>
      <h4>The numbers</h4>
      <dl>
        {#each numbers as [name, value] (name)}<div>
            <dt>{name}</dt>
            <dd>{percent(value)}</dd>
          </div>{/each}
      </dl>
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
    padding: 18px 22px;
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
  dl {
    margin: 0;
  }
  dl div {
    display: flex;
    justify-content: space-between;
    padding: 5px 0;
    border-bottom: 1px dashed rgb(246 236 214 / 0.18);
  }
  dd {
    margin: 0;
    font: 18px var(--font-slab);
    color: var(--coaster);
  }
  ul {
    margin: 0;
    padding-left: 18px;
    display: grid;
    gap: 6px;
  }
</style>
