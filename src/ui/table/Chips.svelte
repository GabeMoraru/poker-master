<!-- Stacks of chips standing on the felt, seen from a player's seat. -->
<script lang="ts">
  import type {ChipValue} from './chips.ts';

  let {
    columns,
    width,
  }: {
    columns: ChipValue[][];
    /** one chip, in px */
    width: number;
  } = $props();

  /** a chip's box in the art (SvgDefs): 24 wide, 13 tall, and what one more on top of it adds */
  const [WIDE, TALL, THICK, GAP] = [24, 13, 4, 1.5];
  const across = $derived(columns.length * (WIDE + GAP) - GAP);
  const high = $derived(TALL + (Math.max(...columns.map((column) => column.length)) - 1) * THICK);
  /** no hand stacks chips quite straight */
  const nudge = (column: number, chip: number) => (((column * 5 + chip * 7) % 5) - 2) * 0.22;
</script>

{#if columns.length}
  <svg
    class="chips"
    viewBox="0 0 {across} {high}"
    style:width="{(across * width) / WIDE}px"
    style:height="{(high * width) / WIDE}px"
    aria-hidden="true"
  >
    {#each columns as column, i (i)}
      {#each column as value, chip (chip)}
        <use
          href="#chip-{value}"
          x={i * (WIDE + GAP) + nudge(i, chip)}
          y={high - TALL - chip * THICK}
          width={WIDE}
          height={TALL}
        />
      {/each}
    {/each}
  </svg>
{/if}

<style>
  .chips {
    display: block;
    flex: none;
    overflow: visible;
    transition:
      width var(--dur-slow) var(--ease-out),
      height var(--dur-slow) var(--ease-out);
    filter: drop-shadow(0 2px 2px rgb(0 0 0 / 0.55));
  }
</style>
