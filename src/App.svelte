<!-- App shell: the front door or the table (a View Transition slides between them), and the open sheet. -->
<script lang="ts">
  import {potSize} from './model/game.ts';
  import {coach} from './app/coach.svelte.ts';
  import {leaveTable, openTable, startNewGame} from './app/table.svelte.ts';
  import {HUMAN, table} from './app/tableState.svelte.ts';
  import {closeSheet, openSheet, ui} from './app/ui.svelte.ts';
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
  <Table />
{:else}
  <Home
    onresume={() => toTable(openTable)}
    onnew={() => toTable(() => startNewGame())}
    onhowto={() => openSheet('howTo')}
  />
{/if}

{#if ui.sheet === 'menu'}
  <Sheet title="Menu" onclose={closeSheet} bind:this={sheet}>
    <MenuSheet
      onnewgame={() => {
        startNewGame();
        sheet?.close();
      }}
      onnotes={() => (ui.sheet = 'notes')}
      onhowto={() => (ui.sheet = 'howTo')}
      onaddtohomescreen={() => (ui.sheet = 'addToHomeScreen')}
      onhome={goHome}
    />
  </Sheet>
{:else if ui.sheet === 'notes'}
  <Sheet title="Coach's notes" onclose={closeSheet} bind:this={sheet}><NotesSheet /></Sheet>
{:else if ui.sheet === 'breakdown' && coach.advice && table.game}
  {const you = $derived(table.game.seats[HUMAN])}
  <Sheet title="The breakdown" onclose={closeSheet} bind:this={sheet}>
    <BreakdownSheet
      advice={coach.advice}
      spot={{facingBet: table.game.toMatch > 0, most: you.stack + you.bet}}
      pot={potSize(table.game)}
    />
  </Sheet>
{:else if ui.sheet === 'howTo'}
  <Sheet title="How to play" onclose={closeSheet} bind:this={sheet}>
    <HowToSheet onaddtohomescreen={() => (ui.sheet = 'addToHomeScreen')} />
  </Sheet>
{:else if ui.sheet === 'addToHomeScreen'}
  <Sheet title="Add to Home Screen" onclose={closeSheet} bind:this={sheet}>
    <HomeScreenGuideSheet ondone={() => sheet?.close()} />
  </Sheet>
{/if}
