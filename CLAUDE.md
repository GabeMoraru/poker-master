# Notes for agents

Svelte 5 (runes; class objects, `{@attach}`, no `class:`/`use:`/`{@const}`) + strict TS + Vite. Same conventions as the
owner's Euchre Master, whose `DESIGN.md` and `PRODUCT.md` define the look (retro Midwest tavern) shared here.

**Audience: iPhone users only**, running the app from its Home Screen icon (standalone). Design, test and fix for that
first (320×568, 375×667, 390×844, 440×956, with 2, 6 and 9 players: `test/mobile.js`). Keep UI text short and plain.

Commands and layout: README. Gate: `npm run check`, `npm test` and `npm run test:coach` (CI runs all three, at once).
While you work run only the test your change touches (`node test/mobile.js`), then the gate once at the end. In a cloud
container first: `export PATH=/opt/node24/bin:$PATH CHROMIUM=/opt/pw-browsers/chromium`.

In a Playwright test wait with `settle(p)` or for a state, never a fixed time: other tests keep the machine busy.

## Layers

- `model/` is pure (no runes or DOM) and runs straight in Node: erasable TS only, `.ts` extensions in imports.
  - `game.ts`: the state machine, plain JSON, saved as-is. Illegal actions throw. Seat 0 is you. A player out of chips gets
    no seat in the next hand; `chairs` says where at the table (`tableSize` places) each seat sits.
  - `view.ts`: what one seat may know. Bots and coach take a `PlayerView` only: fairness is a product promise.
  - `weigh.ts` (`weigh`): what each option is worth after the flop, for coach and opponents alike, from `ranges.ts` (who
    holds what), `solver.ts` (CFR for this street) and `realize.ts` (what equity earns later; from
    `tools/calibrate-realization.mjs`). Before the flop both use `preflop.ts`; with 12 big blinds or
    fewer it solves all in or fold on the spot (`preflop/short.ts`).
  - `coach.ts` (`advise`): turns that into advice, with `explain.ts` (words) and `reads.ts` (habits). `advice.ts` is the
    contract with the UI. Deterministic per view.
  - `bots.ts` (`botAction`): a character (caller, tight, wild, loose, balanced). Before the flop it plays by its cards, like
    people at a live $1/$2 table; after it, over `weigh` with fewer iterations. It never imports `coach.ts`. After a change
    run `tools/simulate.mjs`.
  - The page itself never imports `coach.ts`, `bots.ts` or `weigh.ts` (only the worker does): they bring 2.5 MB of preflop
    strategy with them. What both need is in `advice.ts` and `characters.ts`.
- `src/preflop/data.ts` is generated: never edit it by hand; see `tools/preflop-solver/`. It fits this game only (no
  ante, no rake), for stacks of 15, 20, 28, 40, 63 and 100 big blinds.
- `app/`: `tableState` holds the game in progress, `table` the flow of a hand (everything goes through `commit`), `pace` its
  timing (`pace.scale` shrinks beats in tests), `coach` the coach's answer, `yourMove` judging and playing your move. The
  coach and bots think in a worker (`thinker.worker.ts`). `app/` never imports `ui/`.
- `ui/screens/Table.svelte` only places the parts; each is its own file in `ui/table/`. A new part gets a new file.
- `ui/table/layout.ts` (pure) is the table's geometry for a screen size and number of players. Screen-tall sizes use
  `var(--screen)`, never `svh`/`dvh` (WebKit bug 301108). No hover styles: use `:active`.
- Ids, classes and `data-*` are the tests' contract: keep them when editing markup. `window.T` holds every module's
  exports in dev and test builds.
- Everything that appears, moves, changes or leaves is animated, in and out; `test/animated.js` fails on anything that is
  not. Content that changes in place: `ui/parts/Swap.svelte`; a number or word: `pulse`. No `out:…|global`: it keeps a
  table you left on the page.
- The coach's card fills a room of fixed height (`layout.ts`) whatever it says: nothing on the table moves as it talks.
- Sound: `app/foley.ts` makes each sound from scratch (pure), `app/sound.ts` plays it. Call `play()` where the motion it
  belongs to starts, with that motion's delay. `ui/table/chips.ts` (pure) turns dollars into chips.

## Changing the coach

Run `npm run test:coach` and `node tests/coach-check/fuzz.mjs` before and after. Do not
change a situation to make the coach pass. A text must be true of the hand it is shown with.

## Several threads at once

Areas that can change at the same time without meeting, and the check for each while you work:

| Area                                | Files                                                                       | Check                                  |
| ----------------------------------- | --------------------------------------------------------------------------- | -------------------------------------- |
| Opponents                           | `model/bots`, `model/characters`, `tools/simulate.mjs`                      | `model.test.js`, `tools/simulate.mjs`  |
| The coach's words and pictures      | `model/coach`, `explain`, `reads`, `holding`                                | `npm run test:coach`, `model.test.js`  |
| What a play is worth after the flop | `model/weigh`, `solver`, `ranges`, `realize`, `hands`, `tests/coach-check/` | all of the above                       |
| Preflop ranges                      | `preflop/`, `tools/preflop-solver/`                                         | `check-preflop.mjs`, `preflop.test.js` |
| Flow and motion                     | `app/table`, `app/pace`, `ui/table/flights.ts`, `ui/motion.ts`, `app/sound` | `motion.js`, `animated.js`, `sound.js` |
| Table layout                        | `ui/table/layout.ts`, `Table`, `Seats`, `Seat*`, `Board`                    | `mobile.js`                            |
| Coach card and your moves           | `Coach`, `Picture`, `RangeGrid`, `OptionBars`, `ActionBar`, `app/yourMove`  | `hands.js`, `mobile.js`                |
| Sheets and settings                 | `ui/sheets/`, `ui/parts/`, `app/settings`                                   | `sheets.js`, `mobile.js`               |

- A change to `weigh.ts` or what it uses changes both the coach and the opponents: one thread at a time.
- Before you work in another thread's area, tell that thread. `model/game.ts`, `model/advice.ts` and `app/tableState` are
  shared by all: keep changes there small and merge them first, on their own.
- Branch from the latest `main`, never from another open branch. Keep pull requests small and merge each when it is ready;
  before merging, merge `main` in and let CI run again.
- `npm run assets` only when the home screen or icon changed: its images can't be merged, so on a conflict run it again.

## Workflow

Branch, then a PR to `main`; never push to `main` directly. Every URL is relative (`base: './'`): the app runs under
`/poker-master/`. `app/update.ts` reloads into a new deploy only between hands, with no sheet open.
