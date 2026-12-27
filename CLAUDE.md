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
  - `game.ts`: the state machine, plain JSON, saved as-is. Illegal actions throw. Seat 0 is you.
  - `view.ts`: what one seat may know. Bots and coach take a `PlayerView` only: fairness is a product promise.
  - `coach.ts` (`advise`) is the way in: preflop from `preflop.ts`, else `ranges.ts` (who holds what), `solver.ts` (CFR for
    this street), `realize.ts` (what equity earns later; from `tools/calibrate-realization.mjs`), then `explain.ts` (words)
    and `reads.ts` (habits). `advice.ts` is the contract with the UI. Deterministic per view.
  - The page itself never imports `coach.ts` or `bots.ts` (only the worker does): they bring 720 KB of preflop strategy with
    them. What both need is in `advice.ts` and `characters.ts`.
  - `bots.ts`: a character (caller, tight, wild, loose, balanced). Before the flop it plays by its cards, like people at a
    live $1/$2 table; after it, over the same solver with fewer iterations. After a change run `tools/simulate.mjs`.
- `src/preflop/data.ts` is generated: never edit it by hand; see `tools/preflop-solver/`. It fits this game only (100 big
  blinds, no ante, no rake).
- `app/`: `tableState` holds the game in progress, `table` the flow of a hand (everything goes through `commit`), `pace` its
  timing (`pace.scale` shrinks beats in tests), `coach` the coach's answer, `yourMove` judging and playing your move. The
  coach and bots think in a worker (`thinker.worker.ts`). `app/` never imports `ui/`.
- `ui/screens/Table.svelte` only places the parts; each is its own file in `ui/table/`. A new part gets a new file.
- `ui/table/layout.ts` (pure) is the table's geometry for a screen size and number of players. Screen-tall sizes use
  `var(--screen)`, never `svh`/`dvh` (WebKit bug 301108). No hover styles: use `:active`.
- Ids, classes and `data-*` are the tests' contract: keep them when editing markup. `window.T` holds every module's
  exports in dev and test builds.
- Sound: `app/foley.ts` makes each sound from scratch (pure), `app/sound.ts` plays it. Call `play()` where the motion it
  belongs to starts, with that motion's delay. `ui/table/chips.ts` (pure) turns dollars into chips.

## Changing the coach

Run `npm run test:coach` and `node tests/coach-check/fuzz.mjs` before and after. Do not
change a situation to make the coach pass. A text must be true of the hand it is shown with.

## Several threads at once

Areas that can change at the same time without meeting, and the check for each while you work:

| Area                          | Files                                                                       | Check                                  |
| ----------------------------- | --------------------------------------------------------------------------- | -------------------------------------- |
| Coach and bots after the flop | `model/`, `tests/coach-check/`, `tools/*.mjs`                               | `npm run test:coach`, `model.test.js`  |
| Preflop ranges                | `preflop/`, `tools/preflop-solver/`                                         | `check-preflop.mjs`, `preflop.test.js` |
| Flow and motion               | `app/table`, `app/pace`, `ui/table/flights.ts`, `ui/motion.ts`, `app/sound` | `motion.js`, `sound.js`                |
| Table layout                  | `ui/table/layout.ts`, `Table`, `Seats`, `Seat*`, `Board`                    | `mobile.js`                            |
| Coach card and your moves     | `Coach`, `OptionBars`, `ActionBar`, `app/yourMove`                          | `hands.js`, `mobile.js`                |
| Sheets and settings           | `ui/sheets/`, `ui/parts/`, `app/settings`                                   | `sheets.js`, `mobile.js`               |

- Before you work in another thread's area, tell that thread. `model/game.ts`, `model/advice.ts` and `app/tableState` are
  shared by all: keep changes there small and merge them first, on their own.
- Branch from the latest `main`, never from another open branch. Keep pull requests small and merge each when it is ready;
  before merging, merge `main` in and let CI run again.
- `npm run assets` only when the home screen or icon changed: its images can't be merged, so on a conflict run it again.

## Workflow

Branch, then a PR to `main`; never push to `main` directly. Every URL is relative (`base: './'`): the app runs under
`/poker-master/`. `app/update.ts` reloads into a new deploy only between hands, with no sheet open.
