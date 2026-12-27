<!-- The card table: header, the felt with the seats round it, the board and the pot, your two cards, the coach's card, your
     moves, and the bar tab between hands. Reads `table` and `coach` (app/table.svelte.ts) and calls its actions. -->
<script lang="ts">
  import {untrack} from 'svelte';
  import type {Card} from '../../model/cards.ts';
  import {legalActions, potSize} from '../../model/game.ts';
  import {
    act,
    BEAT_MS,
    boardDelay,
    coach,
    continueAfterHand,
    dismissNudge,
    doneViewingHands,
    HUMAN,
    skipToEnd,
    table,
    youAreIn,
    yourTurn,
  } from '../../app/table.svelte.ts';
  import {settings} from '../../app/settings.svelte.ts';
  import {openNotesOn, openSheet} from '../../app/ui.svelte.ts';
  import {reducedMotion} from '../../lib/motion.ts';
  import {popIn, pulse} from '../motion.ts';
  import ActionBar from '../table/ActionBar.svelte';
  import BarTab from '../table/BarTab.svelte';
  import Coach from '../table/Coach.svelte';
  import {money} from '../table/describe.ts';
  import {dealDelay, dealtFrom, tossed, turnDelay} from '../table/flights.ts';
  import Header from '../table/Header.svelte';
  import {BAR_PX, tableGeometry} from '../table/layout.ts';
  import Seats from '../table/Seats.svelte';
  import TurnedCard from '../table/TurnedCard.svelte';

  /** the table's size and safe-area insets before its first render, so nothing slides to a corrected layout */
  function measureScreenBeforeFirstRender() {
    const probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;left:0;top:0;width:100%;height:var(--screen);padding:var(--safe-top) 0 var(--safe-bottom);box-sizing:border-box;visibility:hidden;pointer-events:none';
    document.body.append(probe);
    const style = getComputedStyle(probe);
    const measured = {
      width: probe.offsetWidth,
      height: probe.offsetHeight,
      safe: {top: parseFloat(style.paddingTop) || 0, bottom: parseFloat(style.paddingBottom) || 0},
    };
    probe.remove();
    return measured;
  }
  const screenAtStart = measureScreenBeforeFirstRender();
  let width = $state(screenAtStart.width);
  let height = $state(screenAtStart.height);
  let safe = $state(screenAtStart.safe);
  /** attachment: reads the safe-area insets (CSS env()) off a hidden probe, again whenever the screen size changes */
  function measureSafeArea(probe: HTMLElement) {
    void width;
    void height;
    const style = getComputedStyle(probe);
    safe = {top: parseFloat(style.paddingTop) || 0, bottom: parseFloat(style.paddingBottom) || 0};
  }

  const game = $derived(table.game!);
  // with the coach off, the table moves up to make room for the tab; nine open hands take the coach's room until then
  const roomBelow = $derived(
    table.tabShown || (settings.learning !== 'off' && !(table.viewingHands && game.players > 6)),
  );
  const geometry = $derived(tableGeometry(width, height, safe.top, safe.bottom, roomBelow, game.players));
  const pot = $derived(potSize(game));
  /** the pot in the middle: this street's bets still sit with their players */
  const potInMiddle = $derived(
    !game.result ? pot - game.seats.reduce((sum, seat) => sum + seat.bet, 0) : table.pot === 'middle' ? pot : 0,
  );
  /** ...and its total grows once they have landed in it */
  let potShown = $state(untrack(() => potInMiddle));
  $effect(() => {
    const total = potInMiddle;
    const landing = setTimeout(() => (potShown = total), BEAT_MS.sweep);
    if (reducedMotion.matches || total < untrack(() => potShown)) potShown = total;
    return () => clearTimeout(landing);
  });
  /** your winnings this game: a hand counts once its pot is paid */
  const yourWinnings = $derived(game.net[HUMAN] - (table.pot === 'paid' ? 0 : (game.result?.net[HUMAN] ?? 0)));
  const you = $derived(game.seats[HUMAN]);
  const legal = $derived(yourTurn() ? legalActions(game) : null);
  const advice = $derived(legal ? coach.advice : null);
  const limpers = $derived(game.log.filter((action) => action.street === 'preflop' && action.type === 'call').length);
  /** the cards the coach's hint is about */
  let highlight = $state<Card[]>([]);
  const compact = $derived(geometry.coachBottom - geometry.coachTop < 200);
</script>

<div
  class="table wood"
  bind:clientWidth={width}
  bind:clientHeight={height}
  data-street={game.street}
  data-your-turn={!!legal}
>
  <div class="safeProbe" {@attach measureSafeArea} aria-hidden="true"></div>

  <Header winnings={yourWinnings} handNumber={game.handNumber} onmenu={() => openSheet('menu')} />

  <div
    class="felt"
    style:left="{geometry.felt.left}px"
    style:top="{geometry.felt.top}px"
    style:width="{geometry.felt.width}px"
    style:height="{geometry.felt.height}px"
    style:border-radius="{geometry.felt.radius}px"
  ></div>

  <div class="pot" style:left="{geometry.pot.x}px" style:top="{geometry.pot.y}px">
    {#if potShown}
      <span class="potChip" id="pot" in:popIn aria-label="Pot {money(potShown)}">
        Pot <b {@attach pulse(potShown)}>{money(potShown)}</b>
      </span>
    {/if}
  </div>

  <div
    class="board"
    style:left="{geometry.board.x}px"
    style:top="{geometry.board.y}px"
    style:--card-width="{geometry.board.width}px"
  >
    {#each [table.dealsSoFar] as deal (deal)}
      <div class="dealt" out:tossed={14}>
        {#each game.board as card, i (i)}
          <div class="boardCard" in:dealtFrom={{from: geometry.pot, delay: boardDelay(i)}}>
            <TurnedCard
              {card}
              delay={turnDelay(boardDelay(i))}
              still={i < table.boardBefore}
              lit={highlight.includes(card)}
            />
          </div>
        {/each}
      </div>
    {/each}
  </div>

  <Seats
    {game}
    {geometry}
    dealKey={table.dealsSoFar}
    dealtHere={table.dealtHere}
    pot={table.pot}
    showHands={settings.showHands}
    onseat={openNotesOn}
  />

  <div
    class={['hole', {folded: you.folded}]}
    id="hole"
    style:left="{geometry.hole.x}px"
    style:top="{geometry.hole.y}px"
    style:--card-width="{geometry.hole.width}px"
  >
    {#each [table.dealsSoFar] as deal (deal)}
      <div class="dealt" out:tossed={14}>
        {#each you.hole as card, i (i)}
          {const delay = $derived(dealDelay(HUMAN, i, game))}
          <div class="holeCard" in:dealtFrom|global={{from: geometry.pot, delay, still: !table.dealtHere}}>
            <TurnedCard {card} delay={turnDelay(delay)} still={!table.dealtHere} lit={highlight.includes(card)} />
          </div>
        {/each}
      </div>
    {/each}
  </div>

  <div
    class="coachSlot"
    style:top="{geometry.coachTop}px"
    style:height="{Math.max(0, geometry.coachBottom - geometry.coachTop)}px"
  >
    <Coach
      {advice}
      thinking={!!legal && coach.thinking}
      judging={coach.judging}
      failed={!!legal && coach.failed}
      mode={settings.learning}
      nudge={table.nudge}
      {compact}
      spot={{facingBet: game.toMatch > 0, most: you.stack + you.bet}}
      {pot}
      onconfirm={() => table.nudge && act(table.nudge.action, {confirmed: true})}
      ondismiss={dismissNudge}
      onhighlight={(cards) => (highlight = cards)}
      onbreakdown={() => openSheet('breakdown')}
    />
  </div>

  <div class="barSlot" style:top="{geometry.barTop}px" style:height="{BAR_PX}px">
    <ActionBar
      {legal}
      street={game.street}
      {pot}
      toMatch={game.toMatch}
      {limpers}
      recommended={settings.learning === 'optimal' && advice ? advice.best : null}
      onact={(action) => act(action)}
      onskip={!youAreIn() && !game.result && !table.skipping ? skipToEnd : null}
      oncontinue={table.viewingHands && !table.tabShown ? doneViewingHands : null}
    />
  </div>

  {#if table.tabShown && game.result}
    <BarTab {game} moves={table.moves} room={height - geometry.coachTop} onnext={continueAfterHand} />
  {/if}
</div>

<style>
  .table {
    position: relative;
    height: var(--screen);
    overflow: clip;
    isolation: isolate;
  }
  .safeProbe {
    position: absolute;
    visibility: hidden;
    padding-top: var(--safe-top);
    padding-bottom: var(--safe-bottom);
  }
  /* the back room's felt: oxblood wool with a stitched line, in a rail of the same walnut */
  .felt {
    position: absolute;
    background:
      radial-gradient(75% 60% at 50% 40%, rgb(255 196 130 / 0.2), transparent 70%),
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='p'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' seed='4' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.1 0 0 0 0 0.02 0 0 0 0 0.02 0 0 0 0.35 0'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23p)'/%3E%3C/svg%3E"),
      var(--felt);
    box-shadow:
      inset 0 0 0 12px var(--felt),
      inset 0 0 0 13px rgb(246 214 170 / 0.22),
      inset 0 10px 40px 4px rgb(0 0 0 / 0.5),
      0 0 0 9px #4a2c18,
      0 0 0 10.5px #7a5230,
      0 0 0 13px #24140b,
      0 18px 30px 6px rgb(0 0 0 / 0.6);
    transition:
      top var(--dur-slow) var(--ease-out),
      height var(--dur-slow) var(--ease-out);
  }
  .pot,
  .board,
  .hole {
    position: absolute;
    translate: -50% -50%;
    display: grid;
    justify-content: center;
    z-index: 10;
    transition: top var(--dur-slow) var(--ease-out);
  }
  /* one deal's cards; the next deal's come out over them while they leave */
  .dealt {
    grid-area: 1 / 1;
    display: flex;
    gap: 4px;
  }
  .potChip {
    padding: 4px 11px;
    border-radius: 12px;
    background: rgb(20 8 6 / 0.72);
    font: 600 14px/1 var(--font-ui);
    color: var(--text-dim);
    white-space: nowrap;
  }
  .potChip b {
    display: inline-block;
    color: var(--text);
    font-size: 16px;
  }
  /* the new cards come out under it */
  .pot {
    z-index: 11;
  }
  .board {
    height: calc(var(--card-width) * 1.4);
    width: calc(var(--card-width) * 5 + 16px);
    justify-content: flex-start;
    /* printed on the felt: where the five cards go */
    background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 140'%3E%3Crect x='2' y='2' width='96' height='136' rx='8' fill='none' stroke='%23f6d6aa' stroke-opacity='.2' stroke-width='2'/%3E%3C/svg%3E")
      0 0 / var(--card-width) 100% space no-repeat;
  }
  .boardCard {
    width: var(--card-width);
  }
  .hole {
    z-index: 30;
    transition:
      top var(--dur-slow) var(--ease-out),
      opacity var(--dur-base) var(--ease-out);
  }
  .holeCard {
    width: var(--card-width);
  }
  .hole.folded {
    opacity: 0.4;
  }
  .coachSlot {
    position: absolute;
    left: 12px;
    right: 12px;
    z-index: 1400;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    pointer-events: none;
  }
  .coachSlot :global(.coach) {
    pointer-events: auto;
  }
  .barSlot {
    position: absolute;
    left: 0;
    right: 0;
    z-index: 1450;
  }
</style>
