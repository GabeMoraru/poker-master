<!-- The dealer button: it slides from seat to seat. -->
<script lang="ts">
  import type {TableGeometry} from './layout.ts';

  let {geometry, seat}: {geometry: TableGeometry; seat: number} = $props();
  const spot = $derived(geometry.seats[seat]);
</script>

<span
  class="dealer"
  aria-label="dealer button"
  style:translate="{spot.x + (spot.inner === 'right' ? 1 : -1) * (geometry.plateWidth / 2 + 0.5)}px {spot.y - 11.5}px"
>
  D
</span>

<style>
  .dealer {
    position: absolute;
    left: -9.5px;
    top: -9.5px;
    z-index: 32;
    width: 19px;
    height: 19px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--coaster);
    color: var(--brick);
    font: 11px var(--font-slab);
    box-shadow:
      inset 0 0 0 1.5px var(--brick),
      0 2px 4px rgb(0 0 0 / 0.6);
    /* the seats' own timing, so it stays with its plate when the whole table moves */
    transition: translate var(--dur-slow) var(--ease-out);
  }
</style>
