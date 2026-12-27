// Replays a situation's action text into a legal, fully spelled-out hand history. Amounts are big blinds.
export const SEATS = {
  2: ['BTN', 'BB'],
  3: ['BTN', 'SB', 'BB'],
  4: ['CO', 'BTN', 'SB', 'BB'],
  5: ['HJ', 'CO', 'BTN', 'SB', 'BB'],
  6: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
  7: ['UTG', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
  8: ['UTG', 'UTG1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
  9: ['UTG', 'UTG1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
};
const STREETS = ['pre', 'flop', 'turn', 'river'];
const near = (a, b) => Math.abs(a - b) < 1e-9;

/**
 * Text is "UTG r2.5, BB c": f fold, x check, c call, b/r bet or raise TO that street total.
 * Preflop, seats that are skipped have folded.
 */
export function replay(spot) {
  const seats = SEATS[spot.players];
  const stack = Object.fromEntries(seats.map((s) => [s, spot.stacks?.[s] ?? spot.stack ?? 100]));
  const start = {...stack};
  const live = new Set(seats);
  const boardCards = (spot.board ?? '').match(/../g) ?? [];
  const last = {0: 0, 3: 1, 4: 2, 5: 3}[boardCards.length];
  const history = [];
  let pot = 0,
    put,
    high,
    minRaise,
    owes;

  const fail = (why) => {
    throw new Error(`${spot.id}: ${why}`);
  };
  if (last === undefined) fail('board must have 0, 3, 4 or 5 cards');
  const pay = (seat, to) => {
    const d = to - put[seat];
    stack[seat] -= d;
    put[seat] = to;
    pot += d;
  };

  const order = (street) => {
    if (street === 0) return seats;
    const button = seats.indexOf('BTN');
    return [...seats.slice(button + 1), ...seats.slice(0, button + 1)];
  };
  const act = (street, seat, move, to) => {
    const free = put[seat] >= high;
    if (move === 'f') {
      live.delete(seat);
    } else if (move === 'x') {
      if (!free) fail(`${seat} can't check`);
    } else if (move === 'c') {
      if (free) fail(`${seat} has nothing to call`);
      to = Math.min(high, put[seat] + stack[seat]);
      pay(seat, to);
    } else {
      const most = put[seat] + stack[seat];
      if (!Number.isInteger(to * 2)) fail(`${to} isn't a whole number of dollars`);
      if (to > most + 1e-9) fail(`${seat} can't afford ${to}`);
      if (to <= high || (to < high + minRaise - 1e-9 && !near(to, most))) fail(`${seat} raise to ${to} is too small`);
      minRaise = Math.max(minRaise, to - high);
      high = to;
      pay(seat, to);
      owes = new Set([...live].filter((s) => s !== seat && stack[s] > 0));
    }
    owes.delete(seat);
    history.push({
      street: STREETS[street],
      seat,
      move: {f: 'fold', x: 'check', c: 'call', b: 'bet', r: 'raise'}[move],
      to: to ?? put[seat],
    });
  };

  for (let street = 0; street <= last; street++) {
    put = Object.fromEntries(seats.map((s) => [s, 0]));
    high = 0;
    minRaise = 1;
    if (street === 0) {
      pay(spot.players === 2 ? 'BTN' : 'SB', 0.5);
      pay('BB', 1);
      high = 1;
    }
    owes = new Set([...live].filter((s) => stack[s] > 0));
    const line = order(street);
    let at = 0;
    const next = () => {
      for (let i = 0; i < line.length; i++) {
        const s = line[(at + i) % line.length];
        if (owes.has(s)) return s;
      }
      return undefined;
    };
    const step = (seat) => {
      at = line.indexOf(seat) + 1;
    };
    for (const word of (spot[STREETS[street]] ?? '')
      .split(',')
      .map((w) => w.trim())
      .filter(Boolean)) {
      const m = word.match(/^(\w+) ([fxcbr])([\d.]*)$/);
      if (!m) fail(`can't read "${word}"`);
      let turn = next();
      while (street === 0 && turn && turn !== m[1]) {
        if (!live.has(m[1])) fail(`${m[1]} already folded`);
        act(0, turn, 'f');
        step(turn);
        turn = next();
      }
      if (turn !== m[1]) fail(`${m[1]} acts out of turn on the ${STREETS[street]} (expected ${turn})`);
      act(street, m[1], m[2], m[3] ? Number(m[3]) : undefined);
      step(m[1]);
    }
    if (street < last) {
      if (next()) fail(`${STREETS[street]} betting isn't finished: ${next()} to act`);
      continue;
    }
    while (street === 0 && next() !== spot.hero) {
      const s = next();
      if (!s) fail('hero has no decision');
      act(0, s, 'f');
      step(s);
    }
    if (next() !== spot.hero) fail(`${next()} is to act, not ${spot.hero}`);
  }
  const toCall = Math.min(high - put[spot.hero], stack[spot.hero]);
  const rivals = [...live].filter((s) => s !== spot.hero);
  // The most hero can win from each rival is what hero can match.
  const reach = put[spot.hero] + toCall;
  const winnable = pot - seats.reduce((x, s) => x + Math.max(0, put[s] - reach), 0);
  return {
    seats,
    start,
    stack,
    history,
    pot,
    winnable,
    toCall,
    rivals,
    price: toCall / (winnable + toCall || 1),
    closes: rivals.every((s) => stack[s] === 0) || stack[spot.hero] === toCall,
    board: boardCards,
  };
}
