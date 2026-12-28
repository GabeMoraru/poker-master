<!-- Content that changes in one place: what was there fades out as the new rises in over it. `on` is what the content
     depends on: each new value swaps it. -->
<script lang="ts">
  import type {Snippet} from 'svelte';
  import type {ClassValue} from 'svelte/elements';
  import {chalkIn, fadeOut} from '../motion.ts';

  let {on, class: className, children}: {on: unknown; class?: ClassValue; children: Snippet} = $props();
</script>

<div class={['swap', className]}>
  {#key on}<div class="swapped" in:chalkIn out:fadeOut>{@render children()}</div>{/key}
</div>

<style>
  .swap {
    display: grid;
    /* never taller than its room: long content scrolls inside it */
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    min-height: 0;
  }
  .swapped {
    grid-area: 1 / 1;
    min-height: 0;
    display: grid;
  }
</style>
