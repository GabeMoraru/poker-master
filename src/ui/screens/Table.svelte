<!-- The card table: where its parts go on this screen. Each part (the seats, the board, the pot, your cards, the coach, your
     moves, the bar tab) is a file of its own in ui/table/. -->
<script lang="ts">
  import {idOf, type Card} from '../../model/cards.ts';
  import {evaluate} from '../../model/evaluate.ts';
  import {gameOver, legalActions, potSize} from '../../model/game.ts';
  import {strongestFive} from '../../model/holding.ts';
  import {coach} from '../../app/coach.svelte.ts';
  import {settings} from '../../app/settings.svelte.ts';
  import {continueAfterHand, doneViewingHands, skipToEnd, startNewGame} from '../../app/table.svelte.ts';
  import {HUMAN, mostYouCanPutIn, table, youAreIn, youWon, yourTurn} from '../../app/tableState.svelte.ts';
  import {openNotesOn, openSheet} from '../../app/ui.svelte.ts';
  import {act, dismissNudge} from '../../app/yourMove.svelte.ts';
  import ActionBar from '../table/ActionBar.svelte';
  import BarTab from '../table/BarTab.svelte';
  import Board from '../table/Board.svelte';
  import Coach from '../table/Coach.svelte';
  import GameOver from '../table/GameOver.svelte';
  import HandName from '../table/HandName.svelte';
  import Header from '../table/Header.svelte';
  import {BAR_PX, tableGeometry} from '../table/layout.ts';
  import Muck from '../table/Muck.svelte';
  import Pot from '../table/Pot.svelte';
  import Seats from '../table/Seats.svelte';
  import YourCards from '../table/YourCards.svelte';
  import YourWin from '../table/YourWin.svelte';

  let {onhome}: {onhome: () => void} = $props();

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
    table.tabShown || (settings.learning !== 'off' && !(table.viewingHands && game.tableSize > 6)),
  );
  /** the table keeps its size as players go out; their places stay empty */
  const wholeTable = $derived(tableGeometry(width, height, safe.top, safe.bottom, roomBelow, game.tableSize));
  const geometry = $derived({...wholeTable, seats: game.chairs.map((chair) => wholeTable.seats[chair])});
  /** the coach's room, also while its card leaves and the table already takes it */
  const coachRoom = $derived(tableGeometry(width, height, safe.top, safe.bottom, true, game.tableSize));
  const over = $derived(gameOver(game));
  const pot = $derived(potSize(game));
  /** your winnings this game: a hand counts once its pot is paid */
  const yourWinnings = $derived(game.net[HUMAN] - (table.pot === 'paid' ? 0 : (game.result?.net[HUMAN] ?? 0)));
  const legal = $derived(yourTurn() ? legalActions(game) : null);
  const advice = $derived(legal ? coach.advice : null);
  const limpers = $derived(game.log.filter((action) => action.street === 'preflop' && action.type === 'call').length);
  /** the cards the coach's hint is about */
  let highlight = $state<Card[]>([]);
  /** the five cards you won with, once the pot is yours; none if everyone folded */
  const winning = $derived.by(() => {
    if (table.pot !== 'paid' || !game.result?.showdown || !youWon()) return [];
    const {hole} = game.seats[HUMAN];
    // yours last: of two equal cards the one in your hand lights up
    const cards = [...game.board, ...hole].map(idOf);
    const five = strongestFive(cards, evaluate(cards));
    return [...hole, ...game.board].filter((card) => five.includes(card));
  });
  const compact = $derived(coachRoom.coachBottom - coachRoom.coachTop < 200);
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

  <Muck {game} {geometry} showHands={settings.showHands} />
  <Pot {game} {geometry} />
  <Board {game} {geometry} {highlight} {winning} />
  <Seats {game} {geometry} showHands={settings.showHands} onseat={openNotesOn} />
  <YourCards {game} {geometry} {highlight} {winning} />
  <HandName {game} {geometry} won={winning.length > 0} />
  <YourWin winnings={game.result ? game.result.net[HUMAN] + game.seats[HUMAN].total : 0} {geometry} />

  <div
    class="coachSlot"
    style:top="{coachRoom.coachTop}px"
    style:height="{coachRoom.coachBottom - coachRoom.coachTop}px"
  >
    <Coach
      {advice}
      thinking={!!legal && coach.thinking}
      judging={coach.judging}
      failed={!!legal && coach.failed}
      mode={settings.learning}
      nudge={table.nudge}
      {compact}
      spot={{facingBet: game.toMatch > 0, most: mostYouCanPutIn(game)}}
      onconfirm={() => table.nudge && act(table.nudge.action, {confirmed: true})}
      ondismiss={dismissNudge}
      onhighlight={(cards) => (highlight = cards)}
      onbreakdown={() => openSheet('breakdown')}
    />
  </div>

  <div class="barSlot" style:top="{geometry.barTop}px" style:height="{BAR_PX}px">
    <ActionBar
      {legal}
      players={game.players}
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

  {#if table.tabShown && game.result && !table.ended}
    <BarTab {game} moves={table.moves} room={height - geometry.coachTop} onnext={continueAfterHand} />
  {/if}
  {#if table.ended && over}
    <GameOver {game} won={over === 'won'} onnew={() => startNewGame()} {onhome} />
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
      height var(--dur-slow) var(--ease-out),
      border-radius var(--dur-slow) var(--ease-out);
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
