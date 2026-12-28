<!-- The 169 starting hands as players chart them: ranks ace to two, pairs down the diagonal, suited hands above it. A cell
     fills from the foot with how often the hand raises (solid) and only calls or checks (light); your own is ringed. -->
<script lang="ts">
  import {percent} from '../../model/explain.ts';

  let {
    raise,
    stay,
    hand,
    whose,
    labels = false,
  }: {
    raise: number[];
    stay: number[];
    /** your hand's cell, ringed */
    hand: number;
    whose: 'you' | 'raiser';
    /** every hand named in its cell: only where the grid is wide */
    labels?: boolean;
  } = $props();

  const RANKS = 'AKQJT98765432';
  const CELL = 20;
  /** a share too small to see as anything but dirt */
  const LEAST = 0.08;
  const nameOf = (k: number) => {
    const [row, col] = [Math.floor(k / 13), k % 13];
    return row === col
      ? RANKS[row] + RANKS[col]
      : col > row
        ? `${RANKS[row]}${RANKS[col]}s`
        : `${RANKS[col]}${RANKS[row]}o`;
  };
  const combosOf = (k: number) => (Math.floor(k / 13) === k % 13 ? 6 : k % 13 > Math.floor(k / 13) ? 4 : 12);
  const shareOf = (weights: number[]) => percent(weights.reduce((sum, w, k) => sum + w * combosOf(k), 0) / 1326);

  const cells = $derived(
    raise.map((raised, k) => ({
      x: (k % 13) * CELL,
      y: Math.floor(k / 13) * CELL,
      raised: raised < LEAST ? 0 : raised,
      stays: stay[k] < LEAST ? 0 : stay[k],
      name: nameOf(k),
    })),
  );
  const described = $derived(
    whose === 'raiser'
      ? `The hands they can have: ${shareOf(raise)} of all hands. Yours: ${nameOf(hand)}`
      : `From here balanced play raises ${shareOf(raise)} of all hands and calls or checks ${shareOf(stay)}` +
          `. ${nameOf(hand)}: raise ${percent(raise[hand])}, call or check ${percent(stay[hand])}`,
  );
</script>

<svg class={['grid', {theirs: whose === 'raiser'}]} viewBox="-8 -8 276 276" role="img" aria-label={described}>
  {#each cells as { x, y, raised, stays, name }, k (k)}
    <rect class="cell" {x} {y} width="18" height="18" />
    {#if stays}<rect class="stays" {x} y={y + 18 * (1 - raised - stays)} width="18" height={18 * stays} />{/if}
    {#if raised}<rect class="raised" {x} y={y + 18 * (1 - raised)} width="18" height={18 * raised} />{/if}
    {#if labels}
      <text x={x + 9} y={y + 12} class={{onDark: raised > 0.9, halo: raised && raised <= 0.9}}>{name}</text>
    {/if}
  {/each}
  {#each ['cutout', 'yours'] as ring (ring)}
    <rect
      class={[ring, {small: !labels}]}
      x={cells[hand].x - 1.5}
      y={cells[hand].y - 1.5}
      width="21"
      height="21"
      rx="2"
    />
  {/each}
</svg>

<style>
  .grid {
    display: block;
    width: 100%;
    aspect-ratio: 1;
  }
  .cell {
    fill: color-mix(in srgb, var(--ink-black) 11%, transparent);
  }
  .raised {
    fill: var(--bottle);
  }
  /* green is yours: what a raiser can have is plain ink, like the rest of what they hold (Picture) */
  .theirs .raised {
    fill: color-mix(in srgb, var(--ink-black) 62%, var(--card-stock));
  }
  .stays {
    fill: color-mix(in srgb, var(--bottle) 45%, var(--card-stock));
  }
  .cutout,
  .yours {
    fill: none;
    stroke: var(--brick);
    stroke-width: 4;
  }
  /* the small grid on the coach's card: heavier, and cut out of the dark cells around it */
  .yours.small {
    stroke-width: 7;
  }
  .cutout.small {
    stroke: var(--card-stock);
    stroke-width: 13;
  }
  text {
    font: 600 9.5px var(--font-ui);
    text-anchor: middle;
    fill: var(--ink-black);
  }
  /* over a part-filled cell */
  .halo {
    stroke: var(--card-stock);
    stroke-width: 2.5;
    paint-order: stroke;
  }
  .onDark {
    fill: var(--card-stock);
  }
</style>
