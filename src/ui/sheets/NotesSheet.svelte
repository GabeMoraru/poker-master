<!-- The coach's notes on the table: what each opponent has shown this game, and how to play against it. Counts anyone at
     the table could keep; the coach's "Against Dale" plays come from the same ones. -->
<script lang="ts">
  import {SEAT_NAMES, table} from '../../app/table.svelte.ts';
  import {percent} from '../../model/explain.ts';
  import {tendencyOf} from '../../model/reads.ts';
  import {reveal} from '../motion.ts';

  const players = $derived(
    table.reads.slice(1).map((read, i) => ({name: SEAT_NAMES[i + 1], read, tendency: tendencyOf(read)})),
  );
  const share = (times: number, chances: number) => (chances ? percent(times / chances) : '–');
</script>

<ul {@attach reveal}>
  {#each players as { name, read, tendency } (name)}
    <li>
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
        {#if tendency}{tendency.text[0].toUpperCase() + tendency.text.slice(1)}{:else}Nothing stands out yet.{/if}
      </p>
    </li>
  {/each}
</ul>
<p class="legend">
  Plays and raises: share of hands before the flop. Bets and folds: after it. Habits need a couple of dozen hands to
  show.
</p>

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
    display: flex;
    justify-content: space-between;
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
