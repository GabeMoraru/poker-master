<!-- Your own chips, standing next to your cards. The amount is on your plate. -->
<script lang="ts">
  import {chipsBehind, stacked} from './chips.ts';
  import Chips from './Chips.svelte';
  import {YOUR_STACK_COLUMNS, type TableGeometry} from './layout.ts';

  let {amount, place}: {amount: number; place: TableGeometry['yourStack']} = $props();
</script>

<div class="yourStack" style:left="{place.x}px" style:top="{place.y}px">
  <Chips columns={stacked(chipsBehind(amount), 10, YOUR_STACK_COLUMNS)} width={place.chip} />
</div>

<style>
  .yourStack {
    position: absolute;
    translate: -50% -100%;
    z-index: 20;
    pointer-events: none;
    transition: top var(--dur-slow) var(--ease-out);
  }
</style>
