// Independent equity calculator. Shares no code with the app on purpose, so the two can disagree.
const RANKS = '23456789TJQKA';
const SUITS = 'cdhs';
export const card = (s) => {
  const r = RANKS.indexOf(s[0]);
  const u = SUITS.indexOf(s[1]);
  if (s.length !== 2 || r < 0 || u < 0) throw new Error(`bad card "${s}"`);
  return r * 4 + u;
};
export const cards = (s) => (s.replace(/\s/g, '').match(/../g) ?? []).map(card);

const straightHigh = (mask) => {
  for (let h = 12; h >= 4; h--) if (((mask >> (h - 4)) & 31) === 31) return h;
  return (mask & 0b1000000001111) === 0b1000000001111 ? 3 : -1;
};
const topBits = (mask, n) => {
  let v = 0;
  for (let r = 12; r >= 0 && n > 0; r--)
    if (mask & (1 << r)) {
      v = v * 13 + r;
      n--;
    }
  return v;
};

/** Score of the best five of 5 to 7 cards. Higher wins, equal ties. */
export function score(hand) {
  const count = new Array(13).fill(0);
  const suit = [0, 0, 0, 0];
  let all = 0;
  for (const c of hand) {
    count[c >> 2]++;
    suit[c & 3] |= 1 << (c >> 2);
    all |= 1 << (c >> 2);
  }
  const make = (cat, v) => cat * 1e6 + v;
  const flush = suit.find((m) => m.toString(2).replaceAll('0', '').length >= 5);
  if (flush !== undefined) {
    const s = straightHigh(flush);
    if (s >= 0) return make(8, s);
  }
  const of = (n) => {
    let m = 0;
    count.forEach((c, r) => {
      if (c >= n) m |= 1 << r;
    });
    return m;
  };
  const high = (m) => 31 - Math.clz32(m);
  const quads = of(4),
    trips = of(3),
    pairs = of(2);
  if (quads) {
    const q = high(quads);
    return make(7, q * 13 + topBits(all & ~(1 << q), 1));
  }
  if (trips) {
    const t = high(trips),
      rest = pairs & ~(1 << t);
    if (rest) return make(6, t * 13 + high(rest));
  }
  if (flush !== undefined) return make(5, topBits(flush, 5));
  const s = straightHigh(all);
  if (s >= 0) return make(4, s);
  if (trips) {
    const t = high(trips);
    return make(3, t * 169 + topBits(all & ~(1 << t), 2));
  }
  if (pairs) {
    const p = high(pairs),
      rest = pairs & ~(1 << p);
    if (rest) {
      const q = high(rest);
      return make(2, (p * 13 + q) * 13 + topBits(all & ~(1 << p) & ~(1 << q), 1));
    }
    return make(1, p * 2197 + topBits(all & ~(1 << p), 3));
  }
  return make(0, topBits(all, 5));
}

/** "QQ+, AKs, KQo, A2s+, T9s, 7h6h" to two-card combos. */
export function range(text) {
  const out = new Map();
  const add = (a, b) => out.set(Math.max(a, b) * 52 + Math.min(a, b), [a, b]);
  const addClass = (hi, lo, kind) => {
    for (let a = 0; a < 4; a++)
      for (let b = 0; b < 4; b++) {
        if (hi === lo ? a <= b : kind === 's' ? a !== b : kind === 'o' ? a === b : false) continue;
        add(hi * 4 + a, lo * 4 + b);
      }
  };
  for (const t of text
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)) {
    if (/^([2-9TJQKA][cdhs]){2}$/.test(t)) {
      add(...cards(t));
      continue;
    }
    const m = t.match(/^([2-9TJQKA])([2-9TJQKA])([so]?)(\+?)$/);
    if (!m) throw new Error(`bad range token "${t}"`);
    const hi = RANKS.indexOf(m[1]),
      lo = RANKS.indexOf(m[2]);
    if (hi < lo) throw new Error(`write the high card first: "${t}"`);
    const last = !m[4] ? lo : hi === lo ? 12 : hi - 1;
    for (let r = lo; r <= last; r++) addClass(hi === lo ? r : hi, r, m[3]);
  }
  return [...out.values()];
}

/** Exact heads-up equity against a range, over every remaining board. Flop or later stays fast. */
export function equity(hero, villain, board) {
  const h = cards(hero),
    b = cards(board);
  const known = new Set([...h, ...b]);
  if (known.size !== h.length + b.length) throw new Error('duplicate card');
  const combos = (typeof villain === 'string' ? range(villain) : villain).filter((v) => !v.some((c) => known.has(c)));
  if (!combos.length) throw new Error('empty range');
  const deck = [...Array(52).keys()].filter((c) => !known.has(c));
  let won = 0,
    total = 0;
  const run = (full, start) => {
    if (full.length < 5) {
      for (let i = start; i < deck.length; i++) run([...full, deck[i]], i + 1);
      return;
    }
    const mine = score([...h, ...full]);
    for (const v of combos) {
      if (full.includes(v[0]) || full.includes(v[1])) continue;
      const theirs = score([...v, ...full]);
      won += mine > theirs ? 1 : mine === theirs ? 0.5 : 0;
      total++;
    }
  };
  run(b, 0);
  return won / total;
}

/** Equity needed to call `call` into a pot that already includes the bet. */
export const priceToCall = (call, pot) => call / (pot + call);
