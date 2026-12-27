<!-- The menu: opponents, players for the next game, seeing every hand, sound, the coach's notes on the table, new game, how to play, Add to Home
     Screen (its demo, again), home. The coach is switched by the neon sign in the header, nowhere else. -->
<script lang="ts">
  import {DIFFICULTIES} from '../../model/characters.ts';
  import {TABLE_SIZES} from '../../model/game.ts';
  import {play} from '../../app/sound.ts';
  import {settings} from '../../app/settings.svelte.ts';
  import {table} from '../../app/tableState.svelte.ts';
  import Choice from '../parts/Choice.svelte';
  import {canAddToHomeScreen} from '../../lib/platform.ts';
  import {rise} from '../motion.ts';

  let {
    onnewgame,
    onnotes,
    onhowto,
    onaddtohomescreen,
    onhome,
  }: {
    onnewgame: () => void;
    onnotes: () => void;
    onhowto: () => void;
    onaddtohomescreen: () => void;
    onhome: () => void;
  } = $props();

  // always: in Safari it is the way to add the app; anywhere else (the Home Screen app, a desktop) the demo watched again
  const homeScreenGuideLabel = canAddToHomeScreen() ? 'Add to Home Screen' : 'Home Screen guide';

  const waitsForNewGame = $derived(
    !!table.game && (table.game.players !== settings.players || table.difficulty !== settings.difficulty),
  );
  const DIFFICULTY_LABEL = {easy: 'Easy', medium: 'Medium', hard: 'Hard'} as const;
  const DIFFICULTY_NOTE = {
    easy: 'Most play far too many hands and call too much. Find out who.',
    medium: 'A real $1/$2 table: many limps and calls, few raises, one or two who know better.',
    hard: 'Play like the coach, with nothing to exploit.',
  } as const;
  const PLAYERS_NOTE: Record<number, string> = {
    2: 'Heads-up: you play most hands and fight for every pot.',
    6: 'Six-max: the usual online table.',
    9: 'Full ring: patience pays, and early seats play few hands.',
  };
</script>

<section class="group">
  <h3>Players</h3>
  <Choice
    id="playersChoice"
    options={TABLE_SIZES.map((size) => ({value: size as number, label: String(size)}))}
    value={settings.players}
    onpick={(players) => (settings.players = players)}
  />
  {#key settings.players}<p class="note" in:rise>{PLAYERS_NOTE[settings.players]}</p>{/key}
</section>

<section class="group">
  <h3>Opponents</h3>
  <Choice
    id="difficultyChoice"
    options={DIFFICULTIES.map((level) => ({value: level, label: DIFFICULTY_LABEL[level]}))}
    value={settings.difficulty}
    onpick={(level) => (settings.difficulty = level)}
  />
  {#key settings.difficulty}<p class="note" in:rise>{DIFFICULTY_NOTE[settings.difficulty]}</p>{/key}
</section>

{#if waitsForNewGame}<p class="note" transition:rise>These start with your next new game.</p>{/if}

<section class="group">
  <h3>Show all hands</h3>
  <Choice
    id="showHandsChoice"
    options={[
      {value: false, label: 'Off'},
      {value: true, label: 'On'},
    ]}
    value={settings.showHands}
    onpick={(on) => (settings.showHands = on)}
  />
  {#key settings.showHands}
    <p class="note" in:rise>
      {settings.showHands
        ? "After each hand you see everyone's cards, even folded ones. Tap Continue when you're done."
        : 'Folded cards stay hidden, like at a real table.'}
    </p>
  {/key}
</section>

<section class="group">
  <h3>Sound</h3>
  <Choice
    id="soundChoice"
    options={[
      {value: false, label: 'Off'},
      {value: true, label: 'On'},
    ]}
    value={settings.sound}
    onpick={(on) => {
      settings.sound = on;
      play('chip', {times: 4});
    }}
  />
  {#key settings.sound}
    <p class="note" in:rise>
      {settings.sound ? 'Cards, chips and a knock for a check. Silent mode mutes them.' : 'A quiet table.'}
    </p>
  {/key}
</section>

<div class="actions">
  <button class="coasterButton primary" id="newGame" onclick={onnewgame}>New game</button>
  <button class="coasterButton" id="openNotes" onclick={onnotes}>Coach's notes</button>
  <button class="coasterButton" id="openHowTo" onclick={onhowto}>How to play</button>
  <button class="coasterButton" id="openHomeScreenGuide" onclick={onaddtohomescreen}>{homeScreenGuideLabel}</button>
  <button class="coasterButton" id="goHome" onclick={onhome}>Home</button>
</div>

<style>
  .group {
    padding: 12px 0;
    border-bottom: 1px solid rgb(246 236 214 / 0.1);
  }
  h3 {
    margin: 0 0 10px;
    font: 700 13px var(--font-ui);
    letter-spacing: 0.2em;
    text-transform: uppercase;
    color: var(--mustard);
  }
  .note {
    margin: 8px 0 0;
    color: var(--text-dim);
    font-size: 16px;
  }
  .actions {
    display: grid;
    gap: 10px;
    padding-top: 16px;
  }
</style>
