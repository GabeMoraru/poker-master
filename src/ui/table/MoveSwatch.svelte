<!-- A move's ink on your chart of starting hands (RangeGrid): solid for a raise, light for a call or check, blank for a
     fold. -->
<script lang="ts">
  import type {Action} from '../../model/game.ts';

  let {move}: {move: Action['type']} = $props();
</script>

<i class="swatch" data-move={move} aria-hidden="true"></i>

<style>
  .swatch {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--bottle) 45%, var(--card-stock));
  }
  .swatch[data-move='raise'] {
    background: var(--bottle);
  }
  .swatch[data-move='fold'] {
    background: color-mix(in srgb, var(--ink-black) 11%, var(--card-stock));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink-black) 35%, transparent);
  }
</style>
