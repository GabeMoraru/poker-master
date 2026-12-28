<!-- The coach's notes on the table: what each opponent has shown this game, and how to play against it. Counts anyone at
     the table could keep; the coach's "Against Dale" plays come from the same ones. -->
<script lang="ts">
  import {nameOf, table} from '../../app/tableState.svelte.ts';
  import {percent} from '../../model/explain.ts';
  import {ui} from '../../app/ui.svelte.ts';
  import {tendencyOf} from '../../model/reads.ts';
  import {pulse, reveal} from '../motion.ts';
  import Swap from '../parts/Swap.svelte';

  const players = $derived(
    table.reads.slice(1).map((read, i) => ({name: nameOf(i + 1), read, tendency: tendencyOf(read)})),
  );
  const handsSeen = $derived(table.reads[1]?.hands ?? 0);
  /** attachment: the notes open at the player whose plate you tapped */
  const showIfTapped = (seat: number) => (row: HTMLElement) => {
    if (ui.notesOn === seat) row.scrollIntoView();
  };
  const share = (times: number, chances: number) => (chances ? percent(times / chances) : '–');
</script>

<!-- a hand can end while the notes are open -->
<Swap on={!handsSeen}>
  <div>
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
                <dd {@attach pulse(share(read.playedHands, read.hands))}>{share(read.playedHands, read.hands)}</dd>
              </div>
              <div>
                <dt>Raises</dt>
                <dd {@attach pulse(share(read.raisedHands, read.hands))}>{share(read.raisedHands, read.hands)}</dd>
              </div>
              <div>
                <dt>Bets</dt>
                <dd {@attach pulse(share(read.bet, read.couldBet))}>{share(read.bet, read.couldBet)}</dd>
              </div>
              <div>
                <dt>Folds to a bet</dt>
                <dd {@attach pulse(share(read.foldedToBet, read.facedBet))}>
                  {share(read.foldedToBet, read.facedBet)}
                </dd>
              </div>
            </dl>
            <p {@attach pulse(tendency?.habit)}>
              {#if tendency}{tendency.habit}{:else}Nothing stands out yet.{/if}
            </p>
          </li>
        {/each}
      </ul>
      <p class="legend">
        Plays and raises: share of hands before the flop. Bets and folds: after it. Habits need a couple of dozen hands
        to show.
      </p>
    {/if}
  </div>
</Swap>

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
