<!-- App shell: the front door or the table (a View Transition slides between them), and the open sheet. -->
<script lang="ts">
  import {potSize} from './model/game.ts';
  import {coach} from './app/coach.svelte.ts';
  import {leaveTable, openTable, startNewGame} from './app/table.svelte.ts';
  import {HUMAN, table} from './app/tableState.svelte.ts';
  import {closeSheet, openSheet, ui, type SheetName} from './app/ui.svelte.ts';
  import {viewTransition} from './lib/motion.ts';
  import Sheet from './ui/parts/Sheet.svelte';
  import Home from './ui/screens/Home.svelte';
  import Table from './ui/screens/Table.svelte';
  import HomeScreenGuideSheet from './ui/sheets/HomeScreenGuideSheet.svelte';
  import BreakdownSheet from './ui/sheets/BreakdownSheet.svelte';
  import NotesSheet from './ui/sheets/NotesSheet.svelte';
  import HowToSheet from './ui/sheets/HowToSheet.svelte';
  import MenuSheet from './ui/sheets/MenuSheet.svelte';
  import SvgDefs from './ui/table/SvgDefs.svelte';

  let sheet: Sheet | undefined = $state();

  const TITLE: Record<SheetName, string> = {
    menu: 'Menu',
    notes: "Coach's notes",
    breakdown: 'The breakdown',
    howTo: 'How to play',
    addToHomeScreen: 'Add to Home Screen',
  };
  /** one sheet for all of them, so going from one to the next changes it in place */
  const title = $derived(ui.sheet && (ui.sheet !== 'breakdown' || coach.advice) ? TITLE[ui.sheet] : null);

  const toTable = (go: () => void) => viewTransition('push', go);
  function goHome() {
    // an open sheet (the menu) leaves with the table in the same slide, not closing again over the home screen
    viewTransition('pop', () => {
      closeSheet();
      leaveTable();
    });
  }
</script>

<SvgDefs />

{#if table.screen === 'table' && table.game}
  <Table onhome={goHome} />
{:else}
  <Home
    onresume={() => toTable(openTable)}
    onnew={() => toTable(() => startNewGame())}
    onhowto={() => openSheet('howTo')}
  />
{/if}

{#if ui.sheet && title}
  <Sheet {title} onclose={closeSheet} bind:this={sheet}>
    {#if ui.sheet === 'menu'}
      <MenuSheet
        onnewgame={() => {
          startNewGame();
          sheet?.close();
        }}
        onnotes={() => openSheet('notes')}
        onhowto={() => openSheet('howTo')}
        onaddtohomescreen={() => openSheet('addToHomeScreen')}
        onhome={goHome}
      />
    {:else if ui.sheet === 'notes'}
      <NotesSheet />
    {:else if ui.sheet === 'breakdown' && coach.advice && table.game}
      {const you = $derived(table.game.seats[HUMAN])}
      <BreakdownSheet
        advice={coach.advice}
        spot={{facingBet: table.game.toMatch > 0, most: you.stack + you.bet}}
        pot={potSize(table.game)}
      />
    {:else if ui.sheet === 'howTo'}
      <HowToSheet onaddtohomescreen={() => openSheet('addToHomeScreen')} />
    {:else if ui.sheet === 'addToHomeScreen'}
      <HomeScreenGuideSheet ondone={() => sheet?.close()} />
    {/if}
  </Sheet>
{/if}
