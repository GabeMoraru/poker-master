<!-- The coach's notes on the table: what each opponent has shown this game, and how to play against it. Counts anyone at
     the table could keep; the coach's "Against Dale" plays come from the same ones. -->
<script lang="ts">
  import {SEAT_NAMES, table} from '../../app/tableState.svelte.ts';
  import {percent} from '../../model/explain.ts';
  import {ui} from '../../app/ui.svelte.ts';
  import {tendencyOf} from '../../model/reads.ts';
  import {reveal} from '../motion.ts';

  const players = $derived(
    table.reads.slice(1).map((read, i) => ({name: SEAT_NAMES[i + 1], read, tendency: tendencyOf(read)})),
  );
  const handsSeen = $derived(table.reads[1]?.hands ?? 0);
  /** attachment: the notes open at the player whose plate you tapped */
  const showIfTapped = (seat: number) => (row: HTMLElement) => {
    if (ui.notesOn === seat) row.scrollIntoView();
  };
  const share = (times: number, chances: number) => (chances ? percent(times / chances) : '–');
</script>

{#if !handsSeen}
  <p class="legend">Nothing yet. Play a hand and the coach starts counting what each player does.</p>
{:else}
  <ul {@attach reveal}>
    {#each players as { name, read, tendency }, i (name)}
      <li {@attach showIfTapped(i + 1)}>
        <h3>{name}</h3>
        <dl>
          <div>
            <dt>Plays</dt>
            <dd>{share(read.playedHands, read.hands)}</dd>
          </div>
          <div>
            <dt>Raises</dt>
            <dd>{share(read.raisedHands, read.hands)}</dd>
          </div>
          <div>
            <dt>Bets</dt>
            <dd>{share(read.bet, read.couldBet)}</dd>
          </div>
          <div>
            <dt>Folds to a bet</dt>
            <dd>{share(read.foldedToBet, read.facedBet)}</dd>
          </div>
        </dl>
        <p>
          {#if tendency}{tendency.habit}{:else}Nothing stands out yet.{/if}
        </p>
      </li>
    {/each}
  </ul>
  <p class="legend">
    Plays and raises: share of hands before the flop. Bets and folds: after it. Habits need a couple of dozen hands to
    show.
  </p>
{/if}

<style>
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li {
    padding: 10px 0;
    border-bottom: 1px solid rgb(246 236 214 / 0.1);
  }
  h3 {
    margin: 0 0 6px;
    font: 20px/1 var(--font-slab);
    color: var(--mustard);
  }
  dl {
    margin: 0;
    display: grid;
    grid-template-columns: repeat(3, 1fr) auto;
    gap: 8px;
  }
  dt {
    font-size: 14px;
    color: var(--text-dim);
  }
  dd {
    margin: 0;
    font: 700 19px/1.1 var(--font-ui);
  }
  p {
    margin: 6px 0 0;
    font-size: 16px;
  }
  .legend {
    color: var(--text-dim);
    font-size: 15px;
  }
</style>
