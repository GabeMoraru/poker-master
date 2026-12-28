/* No-limit hold'em, one hand at a time: a state machine whose states are plain JSON (saved as they are). Seats go
   clockwise from 0 (you). Money is whole dollars. Chips carry over from hand to hand. A player
   without any is out and gets no seat in the next hand: seats are counted among those still playing, `chairs` says where
   at the table each of them sits. Illegal actions throw. Pure. */
import {DECK, idOf, type Card} from './cards.ts';
import {evaluate} from './evaluate.ts';
import {makeRandom, nextRandom, shuffled} from './random.ts';

export const SMALL_BLIND = 1;
export const BIG_BLIND = 2;
/** the buy-in */
export const STACK = 200;
export const TABLE_SIZES = [2, 6, 9] as const;

export type Street = 'preflop' | 'flop' | 'turn' | 'river';
export const STREETS: readonly Street[] = ['preflop', 'flop', 'turn', 'river'];
/** cards on the board on each street */
export const BOARD_SIZE: Record<Street, number> = {preflop: 0, flop: 3, turn: 4, river: 5};

/** `to` on a raise (or a bet, a raise from 0) is the seat's total put in on this street */
export type Action = {type: 'fold'} | {type: 'check'} | {type: 'call'} | {type: 'raise'; to: number};

export interface LoggedAction {
  seat: number;
  street: Street;
  type: Action['type'];
  /** the seat's total on this street after the action */
  to: number;
  /** the chips the action added */
  added: number;
  allIn: boolean;
}

export interface SeatState {
  hole: Card[];
  /** chips behind */
  stack: number;
  /** put in on this street */
  bet: number;
  /** put in over the whole hand */
  total: number;
  folded: boolean;
  /** full raises (or bets) seen when this seat last acted on this street; null before it acts */
  actedAtRaise: number | null;
}

export interface Pot {
  amount: number;
  winners: number[];
  /** seats that could win it */
  contenders: number[];
}
export interface HandResult {
  pots: Pot[];
  /** chips won or lost by each seat this hand */
  net: number[];
  /** cards were turned over; otherwise everyone else folded */
  showdown: boolean;
}

export interface GameState {
  /** still playing */
  players: number;
  /** where each seat sits at the table, of `tableSize` places */
  chairs: number[];
  tableSize: number;
  handNumber: number;
  button: number;
  seats: SeatState[];
  deck: Card[];
  board: Card[];
  street: Street;
  /** the seat to act; null once the hand is over */
  turn: number | null;
  /** the highest bet on this street */
  toMatch: number;
  /** the size of the last full raise: the least a raise must add */
  lastRaiseSize: number;
  /** full raises (or bets) on this street */
  raises: number;
  log: LoggedAction[];
  result: HandResult | null;
  /** each seat's winnings over the session, this hand included once it is over */
  net: number[];
  randomState: number;
}

export const smallBlindSeat = (players: number, button: number) => (players === 2 ? button : (button + 1) % players);
export const bigBlindSeat = (players: number, button: number) => (smallBlindSeat(players, button) + 1) % players;
export const potSize = (state: Pick<GameState, 'seats'>) => state.seats.reduce((sum, seat) => sum + seat.total, 0);

/** what a fixed hand needs: the test bench deals known cards this way */
export interface DealOptions {
  players: number;
  button: number;
  handNumber?: number;
  net?: number[];
  randomState?: number;
  /** cards by seat; the seats left out get random ones */
  holes?: Record<number, Card[]>;
  /** the board's first cards, in order */
  board?: Card[];
  stacks?: number[];
  chairs?: number[];
  tableSize?: number;
}

export function dealHand(options: DealOptions): GameState {
  const {players, button} = options;
  if (!Number.isInteger(players) || players < 2 || players > 9) throw new Error(`dealHand: ${players} players`);
  if (!(button >= 0 && button < players)) throw new Error(`dealHand: button ${button}`);
  const [, randomState] = nextRandom(options.randomState ?? 1);
  const known = [...Object.values(options.holes ?? {}).flat(), ...(options.board ?? [])];
  known.forEach(idOf);
  if (new Set(known).size !== known.length) throw new Error('dealHand: a card was given twice');
  const deck = shuffled(
    DECK.filter((card) => !known.includes(card)),
    makeRandom(randomState),
  );
  const seats = Array.from({length: players}, (_, seat): SeatState => {
    const hole = options.holes?.[seat] ?? deck.splice(0, 2);
    if (hole.length !== 2) throw new Error(`dealHand: seat ${seat} needs two cards`);
    return {
      hole: [...hole],
      stack: options.stacks?.[seat] ?? STACK,
      bet: 0,
      total: 0,
      folded: false,
      actedAtRaise: null,
    };
  });
  const post = (seat: number, amount: number) => putIn(seats[seat], Math.min(amount, seats[seat].stack));
  post(smallBlindSeat(players, button), SMALL_BLIND);
  post(bigBlindSeat(players, button), BIG_BLIND);
  const state: GameState = {
    players,
    chairs: options.chairs ?? Array.from({length: players}, (_, seat) => seat),
    tableSize: options.tableSize ?? players,
    handNumber: options.handNumber ?? 1,
    button,
    seats,
    deck: [...(options.board ?? []), ...deck],
    board: [],
    street: 'preflop',
    turn: null,
    toMatch: BIG_BLIND,
    lastRaiseSize: BIG_BLIND,
    raises: 1,
    log: [],
    result: null,
    net: [...(options.net ?? Array.from({length: players}, () => 0))],
    randomState,
  };
  advance(state, bigBlindSeat(players, button));
  return state;
}

export function newGame(players: number, seed: number): GameState {
  const [value, randomState] = nextRandom(seed);
  return dealHand({players, button: Math.floor(value * players), randomState});
}
export function nextHand(state: GameState): GameState {
  if (!state.result) throw new Error('nextHand: the hand is not over');
  if (gameOver(state)) throw new Error('nextHand: the game is over');
  const {players, button} = state;
  const stay = seatsWithChips(state);
  // the big blind moves to the next player with chips, so nobody skips it or pays it twice; the button follows from it
  const lastBigBlind = bigBlindSeat(players, button);
  const nextBigBlind = Array.from({length: players}, (_, step) => (lastBigBlind + 1 + step) % players).find((seat) =>
    stay.includes(seat),
  )!;
  const beforeIt = stay.length === 2 ? 1 : 2;
  return dealHand({
    players: stay.length,
    button: (stay.indexOf(nextBigBlind) - beforeIt + stay.length) % stay.length,
    chairs: stay.map((seat) => state.chairs[seat]),
    tableSize: state.tableSize,
    handNumber: state.handNumber + 1,
    net: stay.map((seat) => state.net[seat]),
    randomState: state.randomState,
    stacks: stay.map((seat) => state.seats[seat].stack),
  });
}
/** who can play on after a finished hand */
export const seatsWithChips = (state: Pick<GameState, 'seats'>) =>
  state.seats.flatMap((seat, index) => (seat.stack > 0 ? [index] : []));
/** the game ends when you are out of chips, or everyone else is; null while it goes on */
export function gameOver(state: Pick<GameState, 'seats' | 'result'>): 'won' | 'lost' | null {
  if (!state.result) return null;
  const stay = seatsWithChips(state);
  return !stay.includes(0) ? 'lost' : stay.length === 1 ? 'won' : null;
}

function putIn(seat: SeatState, amount: number) {
  seat.stack -= amount;
  seat.bet += amount;
  seat.total += amount;
}

/** what the seat to act may do */
export interface LegalActions {
  canFold: boolean;
  canCheck: boolean;
  /** chips a call adds (all the seat has, when it can't cover the bet); 0 when there is nothing to call */
  callAmount: number;
  /** raise limits as totals on this street, the most being all in (or all that anyone can call); null when the seat may not raise */
  raise: {min: number; max: number} | null;
}
type Bettable = Pick<GameState, 'turn' | 'toMatch' | 'lastRaiseSize' | 'raises'> & {
  seats: Pick<SeatState, 'stack' | 'bet' | 'folded' | 'actedAtRaise'>[];
};
export function legalActions(state: Bettable): LegalActions {
  if (state.turn === null) return {canFold: false, canCheck: false, callAmount: 0, raise: null};
  const seat = state.seats[state.turn];
  const owed = state.toMatch - seat.bet;
  // more than anyone still in can call would only come back
  const max = Math.min(
    seat.bet + seat.stack,
    Math.max(...state.seats.map((other, i) => (i === state.turn || other.folded ? 0 : other.bet + other.stack))),
  );
  // all-ins short of a full raise reopen the betting to a seat that has already acted only once they add up to one
  const mayRaise =
    max > state.toMatch &&
    (seat.actedAtRaise === null || owed >= state.lastRaiseSize) &&
    state.seats.some((other, index) => index !== state.turn && !other.folded && other.stack > 0);
  return {
    canFold: owed > 0,
    canCheck: owed <= 0,
    callAmount: Math.min(Math.max(owed, 0), seat.stack),
    raise: mayRaise ? {min: Math.min(state.toMatch + state.lastRaiseSize, max), max} : null,
  };
}

export function applyAction(previous: GameState, action: Action): GameState {
  if (previous.turn === null) throw new Error('applyAction: the hand is over');
  const legal = legalActions(previous);
  const state = structuredClone(previous);
  const turn = previous.turn;
  const seat = state.seats[turn];
  const before = seat.total;
  switch (action.type) {
    case 'fold':
      if (!legal.canFold) throw new Error('applyAction: nothing to fold to');
      seat.folded = true;
      break;
    case 'check':
      if (!legal.canCheck) throw new Error('applyAction: a bet must be called, raised or folded to');
      break;
    case 'call':
      if (!legal.callAmount) throw new Error('applyAction: nothing to call');
      putIn(seat, legal.callAmount);
      break;
    case 'raise': {
      const {to} = action;
      if (!legal.raise || !Number.isInteger(to) || to < legal.raise.min || to > legal.raise.max)
        throw new Error(`applyAction: illegal raise to ${to} (${JSON.stringify(legal.raise)})`);
      const size = to - state.toMatch;
      putIn(seat, to - seat.bet);
      if (size >= state.lastRaiseSize) {
        state.lastRaiseSize = size;
        state.raises++;
      }
      state.toMatch = to;
    }
  }
  seat.actedAtRaise = state.raises;
  state.log.push({
    seat: turn,
    street: state.street,
    type: action.type,
    to: seat.bet,
    added: seat.total - before,
    allIn: seat.stack === 0 && action.type !== 'fold' && action.type !== 'check',
  });
  advance(state, turn);
  return state;
}

/**
 * The table as the move that turned `previous` into `game` left it, before the street or hand it ended was cleared away:
 * its bet is out, nobody acts. Null when it ended nothing, or was a fold (which puts nothing out). For showing only.
 */
export function lastMoveOfStreet(previous: GameState, game: GameState): GameState | null {
  if (previous.handNumber !== game.handNumber || (previous.street === game.street && !game.result)) return null;
  const move = game.log.at(-1)!;
  if (move.type === 'fold') return null;
  return {
    ...previous,
    turn: null,
    log: game.log,
    seats: previous.seats.map((seat, index) =>
      index === move.seat
        ? {...seat, stack: seat.stack - move.added, bet: move.to, total: seat.total + move.added}
        : seat,
    ),
  };
}

/** finds who acts next after `from`, dealing streets and ending the hand as needed */
function advance(state: GameState, from: number) {
  const {seats, players} = state;
  const live = seats.filter((seat) => !seat.folded);
  if (live.length === 1) return finish(state, false);
  const canAct = live.filter((seat) => seat.stack > 0);
  for (let step = 1; step <= players; step++) {
    const index = (from + step) % players;
    const seat = seats[index];
    if (seat.folded || seat.stack === 0) continue;
    // a blind all in for less than the big blind leaves nothing more to match once no one else is in
    const most = Math.max(...live.map((other) => (other === seat ? 0 : other.bet + other.stack)));
    const owes = seat.bet < Math.min(state.toMatch, most);
    // the last player with chips has nobody to bet into
    if (owes || (seat.actedAtRaise === null && canAct.length > 1)) {
      state.turn = index;
      return;
    }
  }
  returnUncalledBet(state);
  if (state.street === 'river') return finish(state, true);
  state.street = STREETS[STREETS.indexOf(state.street) + 1];
  state.board = state.deck.slice(0, BOARD_SIZE[state.street]);
  for (const seat of seats) {
    seat.bet = 0;
    seat.actedAtRaise = null;
  }
  state.toMatch = 0;
  state.lastRaiseSize = BIG_BLIND;
  state.raises = 0;
  advance(state, state.button);
}

function returnUncalledBet(state: GameState) {
  const [top, second] = state.seats.map((seat, index) => ({index, bet: seat.bet})).sort((a, b) => b.bet - a.bet);
  const extra = top.bet - second.bet;
  if (extra <= 0) return;
  const seat = state.seats[top.index];
  seat.stack += extra;
  seat.bet -= extra;
  seat.total -= extra;
}

function finish(state: GameState, showdown: boolean) {
  state.turn = null;
  returnUncalledBet(state);
  const {seats, players} = state;
  const board = state.board.map(idOf);
  const scores = seats.map((seat) => (seat.folded ? -1 : showdown ? evaluate([...seat.hole.map(idOf), ...board]) : 0));
  const pots: Pot[] = [];
  const won = seats.map(() => 0);
  let floor = 0;
  for (const level of [...new Set(seats.filter((s) => !s.folded).map((s) => s.total))].sort((a, b) => a - b)) {
    // chips a folded seat put in above every live seat's total cannot exist: a bet that is uncalled goes back
    const amount = seats.reduce((sum, seat) => sum + Math.max(0, Math.min(seat.total, level) - floor), 0);
    const contenders = seats.flatMap((seat, index) => (!seat.folded && seat.total >= level ? [index] : []));
    const best = Math.max(...contenders.map((index) => scores[index]));
    const winners = contenders.filter((index) => scores[index] === best);
    const share = Math.floor(amount / winners.length);
    // odd chips go to the first winners left of the button
    const leftOfButton = (index: number) => (index - state.button - 1 + players) % players;
    winners.sort((a, b) => leftOfButton(a) - leftOfButton(b));
    winners.forEach((index, order) => (won[index] += share + (order < amount % winners.length ? 1 : 0)));
    const last = pots.at(-1);
    if (last && last.contenders.join() === contenders.join()) last.amount += amount;
    else if (amount) pots.push({amount, winners, contenders});
    floor = level;
  }
  const net = seats.map((seat, index) => won[index] - seat.total);
  seats.forEach((seat, index) => (seat.stack += won[index]));
  state.result = {pots, net, showdown};
  state.net = state.net.map((total, index) => total + net[index]);
}
