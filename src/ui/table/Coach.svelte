<!-- The coach's menu card between the felt and your moves.
     Hints: one leading question at a time. You answer it with a tap and see how you did and why; at the end your clues
     stand together, and the move is yours to find: the coach's shows only if you ask.
     Optimal: the move as a brick headline, a picture of why (Picture.svelte), a few words, and what the best options win on
     average. Under either, a play that punishes this opponent's habits, and the way to the full breakdown.
     Also asks "Sure?" about a costly move. Pictures first: words say only what no picture here shows. -->
<script lang="ts">
  import type {Advice} from '../../model/advice.ts';
  import type {Card} from '../../model/cards.ts';
  import type {Action} from '../../model/game.ts';
  import type {LearningMode} from '../../app/settings.svelte.ts';
  import {nameOf, type Nudge} from '../../app/tableState.svelte.ts';
  import {chalkIn, fadeOut, reveal, rise} from '../motion.ts';
  import Swap from '../parts/Swap.svelte';
  import ChalkText from './ChalkText.svelte';
  import {describeAction, type Spot} from './describe.ts';
  import MoveSwatch from './MoveSwatch.svelte';
  import OptionBars from './OptionBars.svelte';
  import Picture from './Picture.svelte';

  let {
    advice,
    thinking,
    judging,
    failed,
    mode,
    nudge,
    compact,
    spot,
    pot,
    onconfirm,
    ondismiss,
    onbreakdown,
    onhighlight,
  }: {
    advice: Advice | null;
    thinking: boolean;
    /** weighing the size you just chose */
    judging: boolean;
    failed: boolean;
    mode: LearningMode;
    nudge: Nudge | null;
    /** a short screen: one thing at a time, the options in the breakdown only */
    compact: boolean;
    spot: Spot;
    pot: number;
    onconfirm: () => void;
    ondismiss: () => void;
    onbreakdown: () => void;
    onhighlight: (cards: Card[]) => void;
  } = $props();

  /** how far into the hint steps you are: steps shown, whether the last one's answer is showing, what you picked, and
      whether you asked for the move; back to the start with each new advice */
  const START = {stepsShown: 1, answerShown: false, picked: null as number | null, moveShown: false};
  let progress = $derived(advice ? {...START} : START);
  const {stepsShown, answerShown, picked, moveShown} = $derived(progress);
  const step = $derived(advice?.steps[stepsShown - 1]);
  const lastStep = $derived(!!advice && stepsShown >= advice.steps.length);
  /** the move itself: Optimal, and in Hints once you ask */
  const showsPick = $derived(mode === 'optimal' || moveShown);
  $effect(() => onhighlight(mode === 'hints' ? (step?.cards ?? []) : []));
  /** the picture that explains the pick; the chart of hands stands beside the rest, the others over it */
  const picture = $derived(advice?.pictures[0]);
  const chart = $derived(picture?.kind === 'range');
  /** the price against your chances, where that is what is wrong with folding or calling */
  const doubt = $derived(
    advice?.pictures.find(
      (drawn) =>
        drawn.kind === 'win' &&
        drawn.needed !== null &&
        (drawn.equity > drawn.needed ? nudge?.action.type === 'fold' : nudge?.action.type === 'call'),
    ),
  );
  const MOVE_NAME = {check: 'Check', call: 'Call', raise: 'Raise'} as const;
  const say = (action: Action) => describeAction(action, spot);
  /** what the card is showing: a change of subject or part wipes it and writes the new one */
  const branch = $derived(nudge ?? (judging ? 'judging' : (advice ?? (failed ? 'failed' : 'thinking'))));
  const part = $derived(showsPick ? 'pick' : step ? 'step' : 'clues');
  const page = $derived({branch, part});
  const showing = $derived(!!nudge || (mode !== 'off' && (!!advice || thinking || failed)));
</script>

{#if showing}
  <section class={['menuCard coach', {compact}]} in:rise out:rise={{duration: 180}} aria-live="polite">
    {#key page}
      <!-- the card itself rises (section); a change of subject only fades the new writing up, no second slide -->
      <div class="content spread" in:chalkIn out:fadeOut>
        {#if nudge}
          <h2 class="title">Sure? <span class="costly">{say(nudge.action)}</span></h2>
          {#if doubt}<Picture picture={doubt} />{/if}
          <p class="line"><ChalkText text={nudge.reason} /></p>
          <!-- the coach's way out is the strong button; going ahead anyway is printed in the warning's brick -->
          <div class="actions">
            <button class="inkButton warn" id="playAnyway" onclick={onconfirm}>Do it anyway</button>
            <button class="inkButton strong" id="rethink" onclick={ondismiss}>Rethink</button>
          </div>
        {:else if !advice || judging}
          <p class="line thinking" data-thinking={!failed}>
            {#if failed}
              The coach is stumped by this one. Trust your read.
            {:else}
              {judging ? 'Weighing that size' : 'Thinking it over'}<span class="dots" aria-hidden="true">
                <i>.</i><i>.</i><i>.</i>
              </span>
            {/if}
          </p>
        {:else if showsPick}
          <div class="headline">
            <h2 class="title pick" data-pick={advice.best.type}>{say(advice.best)}</h2>
            <button class="inkButton" id="breakdown" onclick={onbreakdown}>Full breakdown</button>
          </div>
          {#snippet why()}
            <p class="line">
              {#if advice.isCloseCall}<b>Close call.</b>{/if}
              <ChalkText text={advice.why} />
            </p>
          {/snippet}
          {#snippet bars()}
            {#if !compact && advice.options.length > 1}
              <OptionBars options={advice.options} {spot} {pot} most={advice.exploit ? 2 : 3} chartKey={chart} />
            {/if}
          {/snippet}
          {#if chart && picture}
            <div class="beside">
              <Picture {picture} />
              {#if compact}
                <div>
                  {@render why()}
                  <!-- the options are the chart's key; here they are in the breakdown only -->
                  <p class="line chartKey">
                    {#each new Set(advice.options.map((option) => option.action.type)) as move (move)}
                      {#if move !== 'fold'}<span><MoveSwatch {move} /> {MOVE_NAME[move]}</span>{/if}
                    {/each}
                  </p>
                </div>
              {:else}{@render bars()}{/if}
            </div>
            {#if !compact}{@render why()}{/if}
          {:else}
            {#if picture}<Picture {picture} />{/if}
            {@render why()}
            {@render bars()}
          {/if}
          {#if advice.exploit}
            <p class="line exploit">
              <b>Against {nameOf(advice.exploit.seat)}: {say(advice.exploit.action)}.</b>
              {#if !compact}They {advice.exploit.seen}.{/if}
            </p>
          {/if}
        {:else if step}
          {const answerOnly = $derived(compact && answerShown)}
          <!-- how far through the questions you are: a pip per question, inked as you reach it. A short screen shows one
               thing at a time: the answer takes the question's place -->
          {#if !answerOnly}
            <span
              class="stepPips"
              role="img"
              aria-label="Question {stepsShown} of {advice.steps.length}"
              in:chalkIn
              out:fadeOut
            >
              {#each {length: advice.steps.length}, i (i)}
                <span class={['stepPip', {reached: i < stepsShown}]}></span>
              {/each}
            </span>
          {/if}
          <Swap on={answerOnly ? '' : stepsShown}>
            {#if !answerOnly}<h2 class="title question"><ChalkText text={step.question} /></h2>{/if}
          </Swap>
          <Swap on={`${stepsShown} ${answerShown}`} class="stepSwap">
            <div class="spread">
              {#if answerShown}
                <div class={['answer', {beside: step.picture?.kind === 'range'}]}>
                  {#if step.picture?.kind === 'range'}<Picture picture={step.picture} />{/if}
                  {#if step.answer}<p class="line"><ChalkText text={step.answer} /></p>{/if}
                  {#if step.picture && step.picture.kind !== 'range'}
                    <Picture picture={step.picture} most={compact ? 3 : undefined} />
                  {/if}
                </div>
                <div class="actions">
                  {#if step.choices && picked !== null}
                    <!-- how you did, where you tapped -->
                    {const right = $derived(picked === step.choices.right)}
                    <p class={['line verdict', {right}]} data-right={right}>
                      {#if right}
                        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8.5 6.5 12.5 13.5 3.5" /></svg>
                      {/if}
                      <span>{right ? 'Right:' : 'Not quite:'} <b>{step.choices.labels[step.choices.right]}</b></span>
                    </p>
                  {/if}
                  <button
                    class="inkButton"
                    id="nextHint"
                    onclick={() => (progress = {...START, stepsShown: stepsShown + 1})}
                  >
                    {lastStep ? 'Add it up' : 'Next question'}
                  </button>
                </div>
              {:else}
                {#if typeof step.clue === 'string'}
                  <p class="line">{step.clue}</p>
                {:else if step.clue}
                  <Picture picture={step.clue} />
                {/if}
                {#if step.choices}
                  <div class={['actions choices', {across: typeof step.clue === 'object'}]}>
                    {#each step.choices.labels as label, i (label)}
                      <button
                        class="inkButton choice"
                        onclick={() => (progress = {...progress, picked: i, answerShown: true})}
                      >
                        {label}
                      </button>
                    {/each}
                  </div>
                {:else}
                  <div class="actions">
                    <button
                      class="inkButton"
                      id="showAnswer"
                      onclick={() => (progress = {...progress, answerShown: true})}
                    >
                      Show answer
                    </button>
                  </div>
                {/if}
              {/if}
            </div>
          </Swap>
        {:else}
          <!-- the clues together: from here the move is yours to find -->
          {#if !compact}<h2 class="title">So what's your move?</h2>{/if}
          <dl class="clues" {@attach reveal}>
            {#each advice.steps as { takeaway: { label, value } } (label)}
              <div>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            {/each}
          </dl>
          <div class="actions">
            {#if compact}<h2 class="title prompt">Your move?</h2>{/if}
            <button class="inkButton" id="showMove" onclick={() => (progress = {...progress, moveShown: true})}>
              Show the move
            </button>
          </div>
        {/if}
      </div>
    {/key}
  </section>
{/if}

<style>
  .coach {
    position: relative;
    /* clear of the printed hairline, 9px in */
    padding: 15px 20px;
    /* it fills its room, whatever it says: no gap over it, and nothing moves as it talks. Rare long advice scrolls inside */
    height: 100%;
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  }
  /* what it says spreads over the card: first line at the top, buttons at the foot */
  .spread {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 6px;
  }
  .spread > :global(*) {
    flex: none;
  }
  .spread > :global(.stepSwap) {
    flex: 1 0 auto;
  }
  .content {
    grid-area: 1 / 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    /* room for the marked row and the buttons' press, which reach past the column */
    margin-inline: -8px;
    padding-inline: 8px;
  }
  /* the way to the breakdown sits beside the move, not under it: the card must stay clear of your cards */
  .headline {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .title {
    margin: 0;
    font: 26px/1 var(--font-script);
    color: var(--ink-black);
    text-wrap: balance;
  }
  /* the pick is the card's headline, printed in brick */
  .pick,
  .costly {
    color: var(--brick);
  }
  .line {
    margin: 0;
    font: 500 17px/1.28 var(--font-ui);
    color: var(--ink-black);
    text-wrap: pretty;
  }
  .answer {
    display: grid;
    gap: 6px;
  }
  .compact .answer {
    gap: 3px;
  }
  /* three kinds of hands, a line over them and a full-size button just fit */
  .compact .answer:has(:global(.hands)) .line {
    line-height: 1.1;
  }
  .compact .answer :global(.hands) {
    row-gap: 0;
    font-size: 14px;
    line-height: 1.05;
  }
  /* the picture is the answer: drawn large where there is room */
  .coach:not(.compact) .answer {
    --bar: 22px;
    --out: 34px;
    gap: 10px;
  }
  /* the chart of hands at the left, words or options at its right */
  .beside {
    display: grid;
    grid-template-columns: 96px 1fr;
    gap: 14px;
    align-items: center;
  }
  .compact .beside {
    grid-template-columns: 70px 1fr;
    gap: 12px;
  }
  .line.chartKey {
    display: flex;
    gap: 14px;
    font-size: 14px;
  }
  .thinking {
    margin-block: auto;
    text-align: center;
    color: var(--ink-dim);
    /* a quick answer never flashes it */
    animation: appear 200ms var(--ease-out) 250ms both;
  }
  .dots i {
    font-style: normal;
    animation: dot 1.2s linear infinite;
  }
  .dots i:nth-child(2) {
    animation-delay: 0.2s;
  }
  .dots i:nth-child(3) {
    animation-delay: 0.4s;
  }
  @keyframes appear {
    from {
      opacity: 0;
    }
  }
  @keyframes dot {
    0%,
    100% {
      opacity: 0.2;
    }
    40% {
      opacity: 1;
    }
  }
  /* a play for this one opponent: set off by a dashed rule in the bottle ink */
  .exploit {
    padding-top: 6px;
    border-top: 1px dashed color-mix(in srgb, var(--ink-black) 30%, transparent);
    font-size: 15px;
    color: var(--bottle-deep);
  }
  .compact {
    padding: 11px 16px;
  }
  .compact .line {
    font-size: 15px;
  }
  .compact .title {
    font-size: 22px;
  }
  .compact .spread {
    --bar: 9px;
    gap: 2px;
  }
  .actions {
    margin-top: auto;
    display: flex;
    gap: 10px;
    align-items: center;
    justify-content: flex-end;
  }
  .choices {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
  /* a short screen, or a picture over them: the answers share a row evenly */
  .compact .choices,
  .across {
    flex-direction: row;
    gap: 10px;
  }
  .compact .choice,
  .across .choice {
    flex: 1;
    min-width: 0;
    padding: 0 6px;
  }
  .verdict {
    margin-right: auto;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .verdict.right {
    color: var(--bottle);
  }
  .verdict svg {
    width: 16px;
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  /* what you found out, set like prices on a menu: a dotted leader from each clue to its value */
  .clues {
    margin: 0;
    font: 500 17px/1.28 var(--font-ui);
    color: var(--ink-black);
  }
  .compact .clues {
    font-size: 15px;
  }
  .clues div {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }
  .clues div::before {
    content: '';
    order: 1;
    flex: 1;
    border-bottom: 2px dotted color-mix(in srgb, var(--ink-black) 35%, transparent);
  }
  .clues dd {
    order: 2;
    margin: 0;
    font-weight: 700;
  }
  .compact .stepPips {
    top: 17px;
    right: 16px;
  }
  .prompt {
    margin-right: auto;
  }
  /* clear of the pips */
  .question {
    padding-right: 54px;
  }
  /* how far through the questions you are, in the card's top right corner */
  .stepPips {
    position: absolute;
    top: 22px;
    right: 20px;
    display: flex;
    gap: 6px;
    padding-left: 2px;
  }
  /* an empty printed ring; reached, it fills with ink and pops (reduced motion: the ink just fades in) */
  .stepPip {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--ink-black) 45%, transparent);
    transition: background-color var(--dur-fast) var(--ease-out);
  }
  .stepPip.reached {
    background-color: var(--ink-black);
    box-shadow: none;
    animation: pipIn var(--dur-base) var(--ease-spring);
  }
  @keyframes pipIn {
    from {
      transform: scale(0.4);
    }
  }
  /* a button printed on the card: its ink's double rule (thick, a gap of card, thin), like the beer mats' */
  .inkButton {
    --ink: var(--ink-black);
    appearance: none;
    border: 0;
    min-height: 44px;
    padding: 0 16px;
    border-radius: 8px;
    background: transparent;
    color: var(--ink);
    font: 600 16px var(--font-ui);
    letter-spacing: 0.04em;
    white-space: nowrap;
    box-shadow:
      inset 0 0 0 1.5px var(--ink),
      inset 0 0 0 3.5px var(--card-stock),
      inset 0 0 0 4.2px color-mix(in srgb, var(--ink) 50%, transparent);
    transition: scale var(--dur-fast) var(--ease-out);
  }
  /* the move the coach would make: solid ink, a thin card-stock rule inside */
  .inkButton.strong {
    background: var(--ink);
    color: var(--card-stock);
    box-shadow:
      inset 0 0 0 3px var(--ink),
      inset 0 0 0 3.8px color-mix(in srgb, var(--card-stock) 55%, transparent);
  }
  .inkButton.warn {
    --ink: var(--brick);
  }
  @media (prefers-reduced-motion: reduce) {
    .stepPip.reached,
    .dots i {
      animation: none;
    }
  }
</style>
