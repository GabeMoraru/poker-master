# Poker Master

Learn No-Limit Hold'em against computer opponents, with an in-depth coach at your elbow. The sibling of
[Euchre Master](https://github.com/GabeMoraru/euchre-master): the same tavern, its back-room poker table. A web app for
iPhone, run from Safari's **Add to Home Screen** icon (standalone, offline-capable). Desktop browsers work but are out of
scope.

- **Play:** a $1/$2 cash game at a table of 2, 6 or 9. Everyone buys in for $200 (100 big blinds); chips carry over between hands, and a player without any is out. The game ends when you run out, or everyone else does. Opponents:
  Easy, Medium or Hard, most with a habit of their own to notice. On Easy and Medium they play like a live $1/$2 table: many limps and calls, few raises. **Show all hands** in the menu turns everyone's cards over after each hand.
- **Learn:** tap the neon sign to switch the coach. **Hints** asks the questions a good player asks, one at a time:
  you tap an answer, see why, then add the clues up and find the move yourself. It stops a costly move with a "Sure?". **Optimal** shows the best move and size, a picture of why (the
  chart of starting hands, your chance to win against the price, what a bet leads to), how often balanced play makes each move
  and what each costs. **Full breakdown** has the numbers behind it.
- **Real chips and sounds:** bets, the pot and your stack are drawn in $1, $5, $25 and $100 chips; the dealer burns a card
  before each street. Cards, chips and a knock for a check are heard (**Sound** in the menu; silent mode mutes them).
- **Fair:** bots and coach decide from what their seat can see (`src/model/view.ts`), never from hidden cards.
- **No backend:** settings, the game in progress and your record stay on the device (`localStorage`).

## How the coach thinks

- **Before the flop:** ranges solved in advance for exactly this game (`src/preflop/`, made by `tools/preflop-solver/`).
- **After the flop, one opponent:** it narrows both players' likely hands by every action so far, then solves the betting
  of the street on the phone, several bet sizes included (`src/model/solver.ts`). The value of later streets is estimated
  from measured results (`realize.ts`).
- **After the flop, several opponents:** they count as one combined range. That is an estimate, and the breakdown says so.
- **Habits:** once an opponent has shown a clear habit, a note says how to take advantage of it (`reads.ts`).

It is a strong approximation, not a perfect solution. `tests/coach-check/` holds independent situations it must get right.

## Development

```sh
npm install && npm run test:install   # deps + Playwright Chromium
npm run dev                           # dev server with hot reload (?fresh forgets saved data)
npm run check                         # ESLint, Prettier check, svelte-check types, production build (at once)
npm test                              # every test/*.js; or one: node test/mobile.js
npm run test:coach                    # the coach: known answers, preflop ranges, hand-worked situations (15 s on 4 cores)
node tests/coach-check/fuzz.mjs       # the coach in random hands (2 min on 4 cores)
npm run assets                        # regenerate icons and launch screens (public/icons, public/splash)
```

`CHROMIUM=/path/to/chromium` makes the tests and `assets` use a browser already on the machine.

| Path                  | What                                                                                                             |
| --------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `src/model/`          | pure rules engine, per-seat views, the solver, the coach, its explanations and the bots                          |
| `src/preflop/`        | the solved preflop strategy and how to look a hand up in it                                                      |
| `src/app/`            | the game in progress and its pacing, the worker the coach runs in, settings, record                              |
| `src/ui/`, `src/lib/` | screens, the table, sheets; motion primitives and device storage                                                 |
| `public/`             | manifest, icons, launch screens, service worker                                                                  |
| `test/`               | `*.test.js` (Node); `mobile`, `hands`, `motion`, `animated`, `sound`, `sheets`, `install`, `update` (Playwright) |
| `tests/coach-check/`  | independent checks of the coach's advice                                                                         |
| `tools/`              | the preflop solver, bot-against-bot simulation, calibration                                                      |

Changes land through pull requests (`ci.yml`). A merge to `main` publishes to GitHub Pages (`deploy.yml`; Settings ›
Pages › Source must be "GitHub Actions").
