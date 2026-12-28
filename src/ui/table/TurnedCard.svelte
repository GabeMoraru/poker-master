<!-- One card that turns over in 3D when it is shown: dealt face down, or straight onto the board as `dealt` face up. -->
<script lang="ts">
  import {shortName, type Card} from '../../model/cards.ts';
  import {play} from '../../app/sound.ts';
  import {arrive, EASE} from '../../lib/motion.ts';
  import CardBack from './CardBack.svelte';
  import CardFace from './CardFace.svelte';

  let {
    card,
    delay = 0,
    still = false,
    lit = false,
  }: {
    card: Card | null;
    delay?: number;
    /** already showing when it first renders: it does not turn over */
    still?: boolean;
    lit?: boolean;
  } = $props();
  let element: HTMLElement;
  /** what showed last; undefined before the first render */
  let shown: Card | null | undefined;

  $effect(() => {
    if (card && card !== shown && !(still && shown === undefined)) {
      play('flip', {delay: delay + 120});
      arrive(
        element,
        [
          {transform: 'translateY(0) rotateY(180deg) scale(1)'},
          {transform: 'translateY(-14px) rotateY(90deg) scale(1.1)', offset: 0.45},
          {transform: 'none'},
        ],
        {duration: 460, delay, easing: EASE.out, fill: 'backwards'},
      );
    } else if (!card && shown) {
      arrive(element, [{transform: 'rotateY(90deg)'}, {transform: 'none'}], {duration: 230});
    }
    shown = card;
  });
</script>

<div
  class={['holder', {lit, still}]}
  role="img"
  aria-label={card ? shortName(card) : 'face-down card'}
  data-card={card}
>
  <div class="turning" bind:this={element}>
    {#if card}<div class="side"><CardFace {card} /></div>{/if}
    <div class={['side', {back: card}]}><CardBack /></div>
  </div>
</div>

<style>
  .holder {
    width: 100%;
    aspect-ratio: 1 / 1.4;
    perspective: 600px;
  }
  /* the cards a hint is about */
  .lit .side {
    box-shadow:
      0 0 0 3px var(--neon-mustard),
      0 0 16px 2px rgb(255 196 74 / 0.6);
  }
  .turning {
    position: relative;
    width: 100%;
    height: 100%;
    transform-style: preserve-3d;
  }
  .side {
    position: absolute;
    inset: 0;
    border-radius: 9%/6.5%;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
    box-shadow: 0 3px 6px -1px rgb(0 0 0 / 0.65);
    transition: box-shadow var(--dur-base) var(--ease-out);
  }
  .side.back {
    transform: rotateY(180deg);
  }
  /* a screen change's snapshot in WebKit ignores backface-visibility: hide the back of a card that lies face
     up through the slide (one still to turn over shows its back) */
  :global(html[data-nav]) .still .side.back {
    visibility: hidden;
  }
</style>
