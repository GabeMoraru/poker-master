<!-- Shared SVG art, defined once and used by every card, coaster, stamp and chip: the four suit pips (hand-drawn paths on a
     100×100 box), the card back's lattice, the poker chips. -->
<script lang="ts">
  /** clay and the spots on its rim, by value */
  const CHIPS = {
    1: ['#efe2c4', '#5b7480'],
    5: ['#b8352a', '#f4ead3'],
    25: ['#2c6b51', '#f4ead3'],
    100: ['#403732', '#e2a93b'],
  };
</script>

<svg class="defs" width="0" height="0" aria-hidden="true">
  <defs>
    <symbol id="suit-H" viewBox="0 0 100 100">
      <path
        d="M50 91C46 84 30 70 18 57 7 45 3 36 3 27 3 14 13 5 26 5c10 0 18 6 24 16C56 11 64 5 74 5c13 0 23 9 23 22 0 9-4 18-15 30C70 70 54 84 50 91Z"
      />
    </symbol>
    <symbol id="suit-D" viewBox="0 0 100 100">
      <path d="M50 2C59 20 72 36 90 50 72 64 59 80 50 98 41 80 28 64 10 50 28 36 41 20 50 2Z" />
    </symbol>
    <symbol id="suit-S" viewBox="0 0 100 100">
      <path
        d="M50 4C56 16 70 28 82 39c10 9 15 17 15 27 0 12-9 21-21 21-9 0-16-4-21-11 1 9 5 16 13 21v1H32v-1c8-5 12-12 13-21-5 7-12 11-21 11C12 87 3 78 3 66c0-10 5-18 15-27C30 28 44 16 50 4Z"
      />
    </symbol>
    <symbol id="suit-C" viewBox="0 0 100 100">
      <circle cx="50" cy="27" r="21" />
      <circle cx="25" cy="58" r="21" />
      <circle cx="75" cy="58" r="21" />
      <path d="M44 40h12l1 20c1 14 6 24 15 33v2H28v-2c9-9 14-19 15-33Z" />
    </symbol>
    <pattern id="lattice" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="10" height="10" fill="#a92f25" />
      <path d="M0 5h10M5 0v10" stroke="#c7493a" stroke-width="1.4" />
      <circle cx="5" cy="5" r="1.5" fill="#e9c16a" />
    </pattern>
    <!-- a chip lying flat, seen at an angle: its rim, the spots around it, its face -->
    {#each Object.entries(CHIPS) as [value, [clay, spots]] (value)}
      <symbol id="chip-{value}" viewBox="0 0 24 13">
        <path d="M.4 5v3.4a11.6 4.4 0 0 0 23.2 0V5Z" fill={clay} />
        <path d="M2.6 7.4v3.3l3 1.1V8.7ZM9.8 9.4v3.3h4.4V9.4ZM21.4 7.4v3.3l-3 1.1V8.7Z" fill={spots} />
        <path d="M.4 5v3.4a11.6 4.4 0 0 0 23.2 0V5a11.6 4.4 0 0 1-23.2 0Z" fill="#000" opacity=".22" />
        <ellipse cx="12" cy="5" rx="11.6" ry="4.6" fill={clay} stroke="#000" stroke-opacity=".35" stroke-width=".5" />
        <ellipse
          cx="12"
          cy="5"
          rx="10"
          ry="3.8"
          fill="none"
          stroke={spots}
          stroke-width="2.3"
          stroke-dasharray="3.8 3.8"
        />
        <ellipse cx="12" cy="5" rx="7.3" ry="2.6" fill={clay} stroke="#000" stroke-opacity=".25" stroke-width=".4" />
      </symbol>
    {/each}
  </defs>
</svg>

<style>
  .defs {
    position: absolute;
    pointer-events: none;
  }
</style>
