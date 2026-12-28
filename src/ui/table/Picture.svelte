<!-- One of the coach's pictures (advice.ts), printed on its card stock: your chance to win against the price, what a bet
     leads to, the price of a call, whose hands the board suits, what they can hold, the cards that help you, or the chart
     of starting hands. Bottle ink is always yours. -->
<script lang="ts">
  import type {Makeup, Picture} from '../../model/advice.ts';
  import {dollars, percent} from '../../model/explain.ts';
  import CardFace from './CardFace.svelte';
  import RangeGrid from './RangeGrid.svelte';

  let {picture, most = Infinity, labels = false}: {picture: Picture; most?: number; labels?: boolean} = $props();

  const GROUPS: [keyof Makeup, string][] = [
    ['strong', 'Two pair or better'],
    ['topPair', 'Top pair, overpair'],
    ['otherPairs', 'Smaller pair'],
    ['draws', 'Strong draw'],
    ['air', 'Nothing much'],
  ];
  /** strongest first; where there is no room for all, the biggest ones and the rest together */
  const groupsOf = (makeup: Makeup) => {
    const kept =
      most >= GROUPS.length ? GROUPS : GROUPS.toSorted(([a], [b]) => makeup[b] - makeup[a]).slice(0, most - 1);
    const rows = GROUPS.filter((group) => kept.includes(group)).map(([group, name]) => ({name, share: makeup[group]}));
    if (kept !== GROUPS) rows.push({name: 'Anything else', share: 1 - rows.reduce((sum, row) => sum + row.share, 0)});
    return rows;
  };
  /** whole percents that add up to 100, as printed */
  const outcomes = (folds: number, winsCalled: number | null) => {
    const fold = Math.round(folds * 100);
    const win = Math.min(100 - fold, Math.round((1 - folds) * (winsCalled ?? 0) * 100));
    return [
      {kind: 'fold', name: 'They fold', share: fold},
      {kind: 'win', name: 'Call, win', share: win},
      {kind: 'lose', name: 'Call, lose', share: 100 - fold - win},
    ];
  };
</script>

<div class="picture" data-picture={picture.kind}>
  {#if picture.kind === 'win'}
    <div class="key">
      <b>You win {percent(picture.equity)}</b>
      {#if picture.needed !== null}<span class="need">Need {percent(picture.needed)} to call</span>{/if}
    </div>
    <div class="rail" aria-hidden="true">
      <span class="fill" style:width="{picture.equity * 100}%"></span>
      {#if picture.needed !== null}<span class="tick" style:left="{picture.needed * 100}%"></span>{/if}
    </div>
  {:else if picture.kind === 'bet'}
    {const parts = $derived(outcomes(picture.folds, picture.winsCalled))}
    <!-- where the folds alone pay for it: only where there is room to say so -->
    {const bluffs = $derived(labels && (picture.winsCalled ?? 0) < 0.5)}
    <div class="outcomes" aria-hidden="true">
      {#each parts as { kind, share } (kind)}
        {#if share}<span class={kind} style:flex-grow={share}></span>{/if}
      {/each}
      {#if bluffs}<i class="tick" style:left="{picture.foldsNeeded * 100}%"></i>{/if}
    </div>
    <div class="key">
      {#each parts as { kind, name, share } (kind)}
        <span class="part"><i class={['swatch', kind]} aria-hidden="true"></i>{name} <b>{share}%</b></span>
      {/each}
      {#if bluffs}<span class="part need">A pure bluff needs {percent(picture.foldsNeeded)}</span>{/if}
    </div>
  {:else if picture.kind === 'price'}
    <div class="outcomes" aria-hidden="true">
      <span class="pot" style:flex-grow={picture.pot}></span>
      <span class="yours" style:flex-grow={picture.call}></span>
    </div>
    <div class="key">
      <span class="part"><i class="swatch pot" aria-hidden="true"></i>To win <b>{dollars(picture.pot)}</b></span>
      <span class="part"><i class="swatch yours" aria-hidden="true"></i>Your call <b>{dollars(picture.call)}</b></span>
    </div>
  {:else if picture.kind === 'board'}
    <div class="rail board" aria-hidden="true">
      <span class="even" style:left="{50 - 50 * picture.even}%" style:width="{100 * picture.even}%"></span>
      <span class="tick" style:left="{50 + 50 * picture.edge}%"></span>
    </div>
    <div class="key"><span>Suits them</span><span>Both</span><span>Suits you</span></div>
  {:else if picture.kind === 'hands'}
    <ul class="hands">
      {#each groupsOf(picture.makeup) as { name, share } (name)}
        <li>
          <span>{name}</span>
          <span class="rail thin" aria-hidden="true">
            <span class="fill theirs" style:width="{share * 100}%"></span>
          </span>
          <b>{percent(share)}</b>
        </li>
      {/each}
    </ul>
  {:else if picture.kind === 'outs'}
    <div class="outs" aria-hidden="true">
      {#each picture.cards as card (card)}<span class="out"><CardFace {card} /></span>{/each}
    </div>
    <div class="key">
      <span>{picture.cards.length} cards help</span>
      <span>Next card <b>{percent(picture.next)}</b></span>
      {#if picture.byRiver !== null}<span>By the river <b>{percent(picture.byRiver)}</b></span>{/if}
    </div>
  {:else}
    <RangeGrid {...picture} {labels} />
  {/if}
</div>

<style>
  .picture {
    font: 500 15px/1.2 var(--font-ui);
    color: var(--ink-black);
  }
  .key {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0 10px;
  }
  .rail {
    position: relative;
    display: block;
    height: var(--bar, 12px);
    margin-top: 5px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--ink-black) 12%, transparent);
  }
  .rail.thin {
    height: 8px;
    margin: 0;
  }
  .fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--bottle);
    transform-origin: left;
    animation: grow 600ms var(--ease-out) both;
  }
  /* their hands are nobody's good news: plain ink */
  .fill.theirs {
    background: color-mix(in srgb, var(--ink-black) 62%, var(--card-stock));
  }
  /* the price: a line across the bar, and the same line before its number */
  .tick {
    position: absolute;
    top: -4px;
    bottom: -4px;
    width: 3px;
    margin-left: -1.5px;
    border-radius: 1px;
    background: var(--ink-black);
    box-shadow: 0 0 0 1.5px var(--card-stock);
  }
  .need::before {
    content: '';
    display: inline-block;
    width: 3px;
    height: 0.85em;
    margin-right: 6px;
    border-radius: 1px;
    vertical-align: -0.08em;
    background: var(--ink-black);
  }
  .outcomes {
    position: relative;
    display: flex;
    gap: 2px;
    height: var(--bar, 14px);
    margin-bottom: 4px;
    transform-origin: left;
    animation: grow 600ms var(--ease-out) both;
  }
  .outcomes span {
    flex-basis: 0;
    min-width: 2px;
  }
  .outcomes span:first-child {
    border-radius: 4px 0 0 4px;
  }
  .outcomes span:nth-last-child(1 of span) {
    border-radius: 0 4px 4px 0;
  }
  .part {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 14px;
    white-space: nowrap;
  }
  @media (max-width: 374px) {
    .key {
      column-gap: 4px;
    }
    .part {
      gap: 3px;
      font-size: 13px;
    }
    .out {
      max-width: 17px;
    }
  }
  .swatch {
    width: 10px;
    height: 10px;
    border-radius: 2px;
  }
  /* they fold, you take the pot: green too, only lighter */
  .fold {
    background: color-mix(in srgb, var(--bottle) 45%, var(--card-stock));
  }
  .win {
    background: var(--bottle);
  }
  /* striped too, so red and green are never told apart by color alone */
  .lose {
    background: repeating-linear-gradient(
      135deg,
      var(--brick) 0 3px,
      color-mix(in srgb, var(--brick) 55%, var(--card-stock)) 3px 5px
    );
  }
  .pot {
    background: color-mix(in srgb, var(--ink-black) 28%, var(--card-stock));
  }
  .yours {
    background: var(--bottle);
  }
  /* theirs at the left, yours at the right, and the middle that suits both */
  .rail.board {
    background: linear-gradient(
      90deg,
      color-mix(in srgb, var(--ink-black) 62%, var(--card-stock)) 50%,
      var(--bottle) 50%
    );
  }
  .even {
    position: absolute;
    inset-block: 0;
    background: color-mix(in srgb, var(--ink-black) 18%, var(--card-stock));
  }
  .board .tick {
    top: -5px;
    bottom: -5px;
    width: 5px;
    margin-left: -2.5px;
  }
  .hands {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: max-content 1fr max-content;
    gap: 1px 10px;
  }
  .hands li {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    align-items: center;
  }
  .hands b {
    text-align: right;
  }
  .outs {
    display: flex;
    gap: 2px;
  }
  .out {
    flex: 0 1 var(--out, 24px);
    aspect-ratio: 100 / 140;
    filter: drop-shadow(0 1px 1px rgb(0 0 0 / 0.35));
  }
  @keyframes grow {
    from {
      transform: scaleX(0);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .fill,
    .outcomes {
      animation: none;
    }
  }
</style>
