/* One preflop decision, and the solved situation it belongs to. Amounts are big blinds. Shared by the coach and by
   tools/preflop-solver/pack.mjs, which files the solver's output under the same keys. */

export interface PreflopAction {
  /** preflop acting order: 0 acts first, players-2 is the small blind, players-1 the big blind; heads-up 0 is the
      button and small blind */
  seat: number;
  type: 'fold' | 'check' | 'call' | 'raise';
  /** the seat's total bet this round after the action */
  to: number;
}

export interface PreflopSpot {
  players: number;
  hero: number;
  /** a hand class such as 'AKs', '77' or 'T9o' */
  hand: string;
  /** starting stacks, blinds included */
  stacks: number[];
  /** everything done so far, blinds not listed */
  actions: PreflopAction[];
}

/** what a seat faces when it is about to act */
export interface Situation {
  players: number;
  seat: number;
  /** each seat's bet this round */
  bets: number[];
  live: boolean[];
  bet: number;
  pot: number;
  /** who raised, oldest first, and to how much */
  raisers: number[];
  sizes: number[];
  /** seats that called the big blind before any raise, in order */
  limpers: number[];
  /** seats that called the latest raise */
  callers: number[];
  acted: boolean[];
  /** the latest raise puts its maker all-in */
  jam: boolean;
}

export function situation(players: number, seat: number, stacks: number[], actions: PreflopAction[]): Situation {
  const bets = Array.from({length: players}, () => 0);
  bets[players - 2] = 0.5;
  bets[players - 1] = 1;
  const s: Situation = {
    players,
    seat,
    bets,
    live: bets.map(() => true),
    bet: 1,
    pot: 1.5,
    raisers: [],
    sizes: [],
    limpers: [],
    callers: [],
    acted: bets.map(() => false),
    jam: false,
  };
  for (const {seat: who, type, to} of actions) {
    s.acted[who] = true;
    if (type === 'fold') s.live[who] = false;
    if (type === 'call') (s.raisers.length ? s.callers : s.limpers).push(who);
    if (type === 'raise') {
      s.raisers.push(who);
      s.sizes.push(to);
      s.callers = [];
      s.jam = to >= stacks[who] - 0.01;
      s.bet = to;
    }
    if (type === 'call' || type === 'raise') bets[who] = to;
  }
  s.pot = bets.reduce((sum, b) => sum + b, 0);
  return s;
}

/** The solved situation this decision is filed under, or null when none fits. A table of n plays like a table of nine
    after 9 - n folds, so seats are counted from the big blind (seat 8); heads-up has its own set, marked H. */
export function keyOf(s: Situation): string | null {
  const at = (seat: number) => String(seat + 9 - s.players);
  const table = s.players === 2 ? 'H' : '';
  const hero = at(s.seat);
  const [first, second] = s.raisers;
  const isLive = (seat: number) => s.live[seat] && seat !== s.seat;
  switch (s.raisers.length) {
    case 0:
      if (!s.limpers.length) return `${table}o${hero}`;
      return `${table}l${at(s.limpers[0])}${hero}${Math.min(2, s.limpers.length)}`;
    case 1: {
      if (!s.limpers.length) return `${table}v${at(first)}${hero}${Math.min(2, s.callers.length)}`;
      const others = s.limpers.filter((seat) => isLive(seat) && seat !== first).length ? 1 : 0;
      return `${table}${s.limpers.includes(s.seat) ? 'i' : 'j'}${at(first)}${hero}${others}`;
    }
    case 2: {
      const limped = s.limpers.length > 0;
      if (s.seat === first) {
        const others = s.live.some((live, seat) => live && s.acted[seat] && seat !== first && seat !== second) ? 1 : 0;
        return `${table}${limped ? 'T' : 't'}${at(first)}${at(second)}${others}`;
      }
      if (limped) return null;
      if (s.acted[s.seat]) return `${table}s${at(second)}${hero}${s.live[first] ? 1 : 0}`;
      return `${table}c${at(first)}${at(second)}${hero}`;
    }
    case 3:
      // the re-raiser faces a 4-bet; one from a third seat is played like one from the opener
      if (s.seat !== second || first === second) return null;
      return `${table}${s.jam ? 'F' : 'f'}${at(first)}${hero}`;
    case 4:
      return s.jam && s.seat === s.raisers[2] && s.seat === first ? `${table}p${hero}${at(second)}` : null;
    default:
      return null;
  }
}
