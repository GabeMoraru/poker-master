<!-- How this table works: the stakes, the coach, its words and the opponents (and, in Safari, a way back to the Add to Home
     Screen guide). For someone who knows the rules of hold'em; the ranking of hands is here to check. -->
<script lang="ts">
  import {CATEGORIES} from '../../model/evaluate.ts';
  import {BIG_BLIND, SMALL_BLIND, STACK} from '../../model/game.ts';
  import {capital} from '../../model/explain.ts';
  import {canAddToHomeScreen} from '../../lib/platform.ts';
  import {reveal} from '../motion.ts';

  let {onaddtohomescreen}: {onaddtohomescreen: () => void} = $props();

  const GLOSSARY = [
    ['Position', 'Acting after the others. You see what they do first, so you can play more hands.'],
    ['Equity', 'Your share of the pot if the hand went to a showdown now, against what they can hold.'],
    ['Range', 'Every hand a player could have, given what they have done so far.'],
    ['Value bet', 'A bet that worse hands call.'],
    ['Bluff', 'A bet that better hands fold to.'],
    ['Semi-bluff', 'A bluff with a draw: it can still win when called.'],
    ['Pot odds', 'What a call costs as a share of the final pot. Win that often and calling breaks even.'],
    ['Balanced play', 'The strategy nobody can exploit. The coach starts there, then shows where a habit pays more.'],
  ];
</script>

<div class="howTo" {@attach reveal}>
  <section>
    <h3>The table</h3>
    <p>
      No-limit hold'em with ${SMALL_BLIND} and ${BIG_BLIND} blinds. Everyone sits down with ${STACK}, a hundred big
      blinds. Chips carry over to the next hand. A player with none left is out, and the game ends when you are, or when
      everyone else is. All in puts in no more than someone can call. Your winnings add up in the header. Pick 2, 6 or 9
      players in the menu.
    </p>
  </section>

  <section>
    <h3>The coach</h3>
    <p>
      Tap the neon sign to switch it. <b>Hints</b> asks the questions a good player asks. Tap an answer, see why, then
      add it up and find the move yourself. It checks with you before a costly one. <b>Optimal</b> shows the move, a
      picture of why, and how often to play each move: 100% is clear, a split means mix it up. <b>Full breakdown</b> has the
      rest.
    </p>
    <p>
      After each hand, the tab ticks your good moves and shows a better one for the rest: a slip is small, a mistake is
      not. The coach and the opponents never see hidden cards.
    </p>
  </section>

  <section>
    <h3>The opponents</h3>
    <p>
      On Easy and Medium they play like a real $1/$2 table: many calls, few raises. Most have a habit, new every game.
      Tap a player for the coach's notes; once a habit shows, the coach points out the play that punishes it. On Hard
      they play like the coach.
    </p>
  </section>

  <section>
    <h3>The coach's words</h3>
    <dl>
      {#each GLOSSARY as [term, meaning] (term)}<dt>{term}</dt>
        <dd>{meaning}</dd>{/each}
    </dl>
  </section>

  <section>
    <h3>Hands, best first</h3>
    <ol>
      {#each CATEGORIES.toReversed() as category (category)}<li>{capital(category)}</li>{/each}
    </ol>
  </section>

  {#if canAddToHomeScreen()}
    <section>
      <h3>Play full screen</h3>
      <p>Add Poker Master to your Home Screen: it opens like an app, even offline.</p>
      <button class="coasterButton" id="howToHomeScreenGuide" onclick={onaddtohomescreen}>Show me how</button>
    </section>
  {/if}
</div>

<style>
  .howTo {
    display: grid;
    gap: 18px;
    font-size: 18px;
    line-height: 1.4;
  }
  h3 {
    margin: 0 0 6px;
    font: 22px var(--font-slab);
    color: var(--mustard);
  }
  p {
    margin: 0 0 8px;
    max-width: 62ch;
  }
  b,
  dt {
    color: var(--coaster);
    font-weight: 700;
  }
  dl,
  ol {
    margin: 0;
  }
  dd {
    margin: 0 0 8px;
  }
  ol {
    padding-left: 24px;
  }
</style>
