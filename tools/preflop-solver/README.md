# Preflop solver

Computes the coach's preflop play for this app: no-limit hold'em, no rake, no ante, 100 big blinds. No published chart
was copied; public figures were used only to check the result.

## Method

`solve.cpp` deals random hands and boards and lets every seat play against the others with Monte Carlo counterfactual
regret minimisation (external sampling). Each deal is learned from 32 times: the board and the other
seats' cards stay, and the learning seat plays 32 different hands against them at once. It plays the hand out after the flop too, so a hand's preflop value includes
position, draws and being outplayed, not only all-in equity. After the flop each street groups hands into 200 strength
buckets (by the distribution of their equity on later cards) with one or two bet sizes, a raise and all-in.

A table of 3 to 8 seats plays like the last seats of a 9-seat table once the seats in front have folded, so one 9-seat
solution covers 3 to 9. Heads-up is solved on its own.

Raise sizes: a live $1/$2 table opens to $10, so 3 to 9 seats open 5 big blinds, plus one for each limper; heads-up opens
2.5. Opens of 2.5 (3 from the small blind) at a full table and of 4.5 heads-up are solved too. 3-bet 3x in position and about 4.2x out of position plus one raise per
caller, 4-bet 2.2x or 2.6x, then all-in.

## Where it is approximate

- Heads-up play after the flop is a coarse version of the real game; pots with three or four players are coarser still,
  and at most four players see a flop.
- Pots limped by a seat other than the small blind assume a typical loose limper, because balanced play never limps there.
- Other opens are blended between the solved sizes (2.5 and 5; heads-up 2.5 and 4.5), or stretched by pot odds. Lines nobody solved, and
  all-ins out of the blue, are estimated from ranges and equity. The coach marks these `adjusted` and `estimated`.
- A raise with three or more callers stretches the play solved for two, and calls there are probably a little too tight.
- Stacks other than 100 big blinds reuse the 100-big-blind play with sizes capped, marked `estimated`.

## Rebuild

About 20 minutes in all on 4 cores (the number after the players is millions of deals):

```sh
g++ -O3 -march=native -ffast-math -std=c++17 -pthread tools/preflop-solver/solve.cpp -o /tmp/solve
/tmp/solve /tmp/tables.bin /tmp/hu.jsonl 2 15 2.5 nolimp      # heads-up
/tmp/solve /tmp/tables.bin /tmp/hu-limp.jsonl 2 15 2.5 normal # heads-up, for limped pots
/tmp/solve /tmp/tables.bin /tmp/hu-big.jsonl 2 10 4.5 nolimp
/tmp/solve /tmp/tables.bin /tmp/nine.jsonl 9 40 5 normal
/tmp/solve /tmp/tables.bin /tmp/nine-limp.jsonl 9 40 5 limp
/tmp/solve /tmp/tables.bin /tmp/nine-small.jsonl 9 40 2.5 normal
node tools/preflop-solver/pack.mjs 9:/tmp/nine.jsonl 9:/tmp/nine-limp.jsonl:L 9:/tmp/nine-small.jsonl:S \
  2:/tmp/hu.jsonl 2:/tmp/hu-limp.jsonl:L 2:/tmp/hu-big.jsonl:B
```

More deals are less noisy. To see whether there were enough, solve the same table twice with another seed (the last two
arguments are threads and seed: `4 2`) and compare: `node tools/preflop-solver/compare.mjs a.jsonl b.jsonl`. Do the same
to compare a changed solver with the old one: a real change shows as more than two seeds differ. Limped pots settle
slowest; below 30 million deals their ranges are visibly off.

`tables.bin` (1.3 GB of card tables) is built on the first run. `equity.json` holds the all-in equities it computed.
