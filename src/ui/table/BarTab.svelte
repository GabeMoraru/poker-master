<!-- The bar tab that settles a hand: a torn receipt sliding up over your moves with what you won or lost, who showed what,
     and each of your moves: ticked, or with the coach's better one and how far off it was. -->
<script lang="ts">
  import {evaluate, describeScore} from '../../model/evaluate.ts';
  import {idOf} from '../../model/cards.ts';
  import {gameOver, type GameState} from '../../model/game.ts';
  import {HUMAN, nameOf, type ReviewedMove} from '../../app/tableState.svelte.ts';
  import {arrive, EASE, screenChangeMs} from '../../lib/motion.ts';
  import {rise} from '../motion.ts';
  import {describeAction, money, signedMoney} from './describe.ts';

  let {
    game,
    moves,
    room,
    onnext,
  }: {
    game: GameState;
    moves: ReviewedMove[];
    /** the height it may take: your cards stay in view above it */
    room: number;
    onnext: () => void;
  } = $props();

  const result = $derived(game.result!);
  const yours = $derived(result.net[HUMAN]);
  const headline = $derived(
    yours > 0 ? `You win ${money(yours)}` : yours < 0 ? `You lose ${money(-yours)}` : 'You break even',
  );
  /** who took the pot, and with what if the cards were shown */
  const detail = $derived.by(() => {
    const winners = [...new Set(result.pots.flatMap((pot) => pot.winners))];
    const names = winners.map((seat) => nameOf(seat));
    if (!result.showdown)
      return winners[0] === HUMAN ? 'Everyone else folded.' : `${names[0]} takes it. Everyone else folded.`;
    if (result.pots.some((pot) => pot.winners.join() !== result.pots[0].winners.join())) {
      const [main, ...sides] = result.pots.map((pot) => pot.winners.map((seat) => nameOf(seat)).join(' and '));
      const one = result.pots[0].winners.length === 1 && result.pots[0].winners[0] !== HUMAN;
      return `${main} ${one ? 'takes' : 'take'} the main pot, ${[...new Set(sides)].join(' and ')} the side pot.`;
    }
    const hand = describeScore(evaluate([...game.seats[winners[0]].hole, ...game.board].map(idOf)));
    return names.length > 1
      ? `${list(names)} split it.`
      : `${names[0]} ${winners[0] === HUMAN ? 'win' : 'wins'} with ${hand}.`;
  });
  const list = (names: string[]) =>
    names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  /** opponents this hand left without chips */
  const out = $derived(game.seats.flatMap((seat, i) => (seat.stack || i === HUMAN ? [] : [nameOf(i)])));
  const STREET_NAME = {preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River'} as const;

  function slideUp(node: HTMLElement) {
    if (screenChangeMs()) return; // back at a finished hand, it slides in with the table
    arrive(
      node,
      [
        {transform: 'translateY(110%) rotate(2deg)', opacity: 0.6},
        {transform: 'translateY(-3%) rotate(-0.6deg)', opacity: 1, offset: 0.7},
        {transform: 'none'},
      ],
      {duration: 640, easing: EASE.out},
    );
  }
</script>

<!-- settled: the receipt sinks away as the next hand is dealt -->
<div class="tabWrap" out:rise={{y: '110%', duration: 320}}>
  <article class="tab" style:max-height="calc({room}px - var(--safe-bottom) - 14px)" {@attach slideUp} id="barTab">
    <h2 class={['headline', {ours: yours > 0}]}>{headline}</h2>
    <p class="detail">
      {detail}
      {#if out.length}{list(out)} {out.length > 1 ? 'are' : 'is'} out of chips.{/if}
    </p>
    {#if moves.length}
      <div class="scroller">
        <table class="moves">
          <thead>
            <tr><th></th><th>You</th><th colspan="2">Better</th></tr>
          </thead>
          <tbody>
            {#each moves as move, i (i)}
              <tr>
                <td class="street">{move.street === moves[i - 1]?.street ? '' : STREET_NAME[move.street]}</td>
                <td>{describeAction(move.yours, move)}</td>
                {#if move.good}
                  <td colspan="2" class="mark good">
                    <svg viewBox="0 0 16 16" role="img" aria-label="Good move">
                      <path d="M2.5 8.5 6.5 12.5 13.5 3.5" />
                    </svg>
                  </td>
                {:else}
                  <td>{describeAction(move.coach, move)}</td>
                  <td class={['mark', {big: move.big}]}>{move.big ? 'Mistake' : 'Slip'}</td>
                {/if}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
    <div class="buttons">
      <span class="total">Total {signedMoney(game.net[HUMAN])}</span>
      <button class="coasterButton primary" id="nextHand" onclick={onnext}>
        {gameOver(game) ? 'Finish' : 'Next hand'}
      </button>
    </div>
  </article>
</div>

<style>
  .tabWrap {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 1660;
    padding: 0 14px calc(var(--safe-bottom) + 14px);
    display: grid;
    justify-items: center;
  }
  .tab {
    width: min(100%, 380px);
    display: flex;
    flex-direction: column;
    padding: 18px 20px 16px;
    color: var(--ink-black);
    background: repeating-linear-gradient(0deg, transparent 0 27px, rgb(36 90 68 / 0.12) 27px 28px), #f7efdc;
    /* torn top edge */
    -webkit-mask:
      conic-gradient(#000 0 0) 50% 100% / 100% calc(100% - 7px) no-repeat,
      conic-gradient(from 135deg at top, #000 90deg, #0000 0) 50% 0 / 14px 7px repeat-x;
    mask:
      conic-gradient(#000 0 0) 50% 100% / 100% calc(100% - 7px) no-repeat,
      conic-gradient(from 135deg at top, #000 90deg, #0000 0) 50% 0 / 14px 7px repeat-x;
    filter: drop-shadow(0 12px 18px rgb(0 0 0 / 0.6));
  }
  .headline {
    margin: 4px 0 0;
    font: 36px/1 var(--font-script);
    color: var(--brick);
  }
  .headline.ours {
    color: var(--bottle);
  }
  .detail {
    margin: 4px 0 8px;
    font: 500 17px/1.25 var(--font-ui);
  }
  .scroller {
    min-height: 0;
    overflow-y: auto;
    margin-bottom: 12px;
  }
  .moves {
    width: 100%;
    border-collapse: collapse;
    font: 500 15px/1.2 var(--font-ui);
  }
  th {
    font: 700 12px var(--font-ui);
    letter-spacing: 0.06em;
    text-align: left;
    color: #6e5c47;
  }
  td,
  th {
    padding: 3px 6px 3px 0;
  }
  tbody td {
    border-top: 1px dashed rgb(35 26 20 / 0.3);
  }
  .street {
    color: #6e5c47;
  }
  .mark {
    text-align: right;
    padding-right: 0;
  }
  .mark.big {
    color: var(--brick);
    font-weight: 700;
  }
  .good svg {
    width: 15px;
    vertical-align: -2px;
    fill: none;
    stroke: var(--bottle);
    stroke-width: 2.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .buttons {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .total {
    font: 18px var(--font-slab);
  }
</style>
