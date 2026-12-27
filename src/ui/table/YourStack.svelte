<!-- Your own chips, standing next to your cards. The amount is on your plate. -->
<script lang="ts">
  import {chipsBehind, stacked} from './chips.ts';
  import {chalkIn, fadeOut} from '../motion.ts';
  import Chips from './Chips.svelte';
  import {YOUR_STACK_COLUMNS, type TableGeometry} from './layout.ts';

  let {amount, place}: {amount: number; place: TableGeometry['yourStack']} = $props();
</script>

<div class="yourStack" style:left="{place.x}px" style:top="{place.y}px">
  {#key amount}
    <div class="stacks" in:chalkIn={{delay: 0}} out:fadeOut>
      <Chips columns={stacked(chipsBehind(amount), 10, YOUR_STACK_COLUMNS)} width={place.chip} />
    </div>
  {/key}
</div>

<style>
  .yourStack {
    position: absolute;
    translate: -50% -100%;
    z-index: 20;
    pointer-events: none;
    display: grid;
    place-items: end center;
    transition:
      left var(--dur-slow) var(--ease-out),
      top var(--dur-slow) var(--ease-out);
  }
  .stacks {
    grid-area: 1 / 1;
  }
</style>
