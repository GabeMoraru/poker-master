# Preflop solver

Computes the coach's preflop play for this app: no-limit hold'em, no rake, no ante, stacks of 100 big blinds, and
of 15, 20, 28, 40 and 63. No published chart was copied; public figures were used only to check the result.

## Method

`solve.cpp` deals random hands and boards and lets every seat play against the others with Monte Carlo counterfactual
regret minimisation (external sampling). Each deal is learned from 32 times: the board and the other
seats' cards stay, and the learning seat plays 32 different hands against them at once. It plays the hand out after the flop too, so a hand's preflop value includes
position, draws and being outplayed, not only all-in equity. After the flop each street groups hands into 200 strength
buckets (by the distribution of their equity on later cards), kept apart for each pair from AA to 77, the pairs below, AK, AQ and
all other hands. Without that, tens learn to play like aces of the same strength and look too weak. There are one or two bet sizes, a raise and all-in.

A table of 3 to 8 seats plays like the last seats of a 9-seat table once the seats in front have folded, so one 9-seat
solution covers 3 to 9. Heads-up is solved on its own.

Raise sizes: a live $1/$2 table opens to $10, so 3 to 9 seats open 5 big blinds, plus one for each limper; heads-up opens
2.5. Opens of 2.5 (3 from the small blind) at a full table and of 4.5 heads-up are solved too. 3-bet 3x in position and about 4.2x out of position plus one raise per
caller, 4-bet 2.2x or 2.6x, then all-in. A raise that takes more than 40% of the stack is all-in.

With 15, 20 and 28 big blinds the first raise is 2.5: solved both ways, it wins more than 5 from almost every seat.

## Where it is approximate

- Heads-up play after the flop is a coarse version of the real game; pots with three or four players are coarser still,
  and at most four players see a flop.
- Behind a raise and two callers, single hands are off by up to a few big blinds from seed to seed, and AQo in the big
  blind looks too low at 2.5 below folding. Folding it is right all the same: against these ranges it has just the 20% it
  needs, and it is often dominated (against the raiser alone it wins only two thirds of its equity). So the coach marks
  every situation with two or more callers `estimated`.
- Pots limped by a seat other than the small blind assume a typical loose limper, because balanced play never limps there.
- Other opens are blended between the solved sizes (2.5 and 5; heads-up 2.5 and 4.5), or stretched by pot odds. Lines nobody solved, and
  all-ins out of the blue, are estimated from ranges and equity. The coach marks these `adjusted` and `estimated`.
- A raise with three or more callers stretches the play solved for two, and calls there are probably a little too tight.
- A stack uses the closest solved one, with sizes capped. Within 26% it counts as solved or `adjusted`; further away (above
  126 big blinds) it is `estimated`. With 12 big blinds or fewer the coach solves all in or fold itself
  (`src/preflop/short.ts`). Calls of a short stack's all-in are worked out from its range, not looked up: that gives
  within about 3% of all hands of what the solver does.

## Rebuild

About 75 minutes in all on 4 cores, with up to 7 GB of memory (the number after the players is millions of deals):

```sh
g++ -O3 -march=native -ffast-math -std=c++17 -pthread tools/preflop-solver/solve.cpp -o /tmp/solve
/tmp/solve /tmp/tables.bin /tmp/hu.jsonl 2 15 2.5 nolimp      # heads-up
/tmp/solve /tmp/tables.bin /tmp/hu-limp.jsonl 2 15 2.5 normal # heads-up, for limped pots
/tmp/solve /tmp/tables.bin /tmp/hu-big.jsonl 2 10 4.5 nolimp
for seed in 1 2 3; do /tmp/solve /tmp/tables.bin /tmp/nine$seed.jsonl 9 80 5 normal 4 $seed; done
/tmp/solve /tmp/tables.bin /tmp/nine-limp.jsonl 9 40 5 limp
/tmp/solve /tmp/tables.bin /tmp/nine-small.jsonl 9 40 2.5 normal
short=
for stack in 15 20 28 40 63; do # about two hours more
  s=/tmp/s$stack; run() { /tmp/solve /tmp/tables.bin $s-$1.jsonl $2 $3 $4 $5 4 1 $stack; }
  run hu 2 15 2.5 nolimp; run hu-limp 2 15 2.5 normal; run hu-big 2 10 4.5 nolimp
  if [ $stack -ge 40 ]; then small=:S big=; else small= big=:B; fi
  run small 9 60 2.5 normal; run big 9 60 5 normal; run limp 9 40 $([ $stack -lt 28 ] && echo 2.5 || echo 5) limp
  short="$short 2:$s-hu.jsonl@$stack 2:$s-hu-limp.jsonl:L@$stack 2:$s-hu-big.jsonl:B@$stack 9:$s-small.jsonl$small@$stack 9:$s-big.jsonl$big@$stack 9:$s-limp.jsonl:L@$stack"
done
node tools/preflop-solver/pack.mjs 9:/tmp/nine1.jsonl 9:/tmp/nine2.jsonl 9:/tmp/nine3.jsonl \
  9:/tmp/nine-limp.jsonl:L 9:/tmp/nine-small.jsonl:S \
  2:/tmp/hu.jsonl 2:/tmp/hu-limp.jsonl:L 2:/tmp/hu-big.jsonl:B \
  $short
```

`pack.mjs` adds up runs of the same table, which steadies rare situations such as the big blind behind a raise and two
callers. More deals are less noisy. To see whether there were enough, solve the same table twice with another seed (the last two
arguments are threads and seed) and compare: `node tools/preflop-solver/compare.mjs a.jsonl b.jsonl`. Do the same
to compare a changed solver with the old one: a real change shows as more than two seeds differ. Limped pots settle
slowest; below 30 million deals their ranges are visibly off.

`tables.bin` (1.3 GB of card tables) is built on the first run. `equity.json` holds the all-in equities it computed.
