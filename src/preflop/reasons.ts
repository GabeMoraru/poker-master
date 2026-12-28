/* Plain-English reasons for a preflop play: one short sentence each, for someone who knows the rules. */
import type {PreflopOption} from './index.ts';
import type {Situation} from './spot.ts';
import {ALL_IN_OR_FOLD} from './short.ts';
import {SHORT} from './strategy.ts';

interface Facts {
  s: Situation;
  hand: number;
  options: PreflopOption[];
  best: number;
  /** all-in equity against everyone in the pot, and how many they are */
  equity: number | null;
  rivals: number;
  /** all-in equity against the last raiser's (or limper's) likely hands, and how many hands those are, 0..1 */
  lead: number | null;
  width: number | null;
  stack: number;
}

const FROM_BUTTON = ['Button', 'Cutoff', 'Hijack', 'Lojack', 'Third seat', 'Second seat', 'First seat'];
export function seatName(seat: number, players: number): string {
  if (players === 2) return seat === 0 ? 'Button' : 'Big blind';
  if (seat === players - 1) return 'Big blind';
  if (seat === players - 2) return 'Small blind';
  if (seat === 0 && players > 4) return 'First seat';
  return FROM_BUTTON[players - 3 - seat];
}
const the = (seat: number, players: number) => `the ${seatName(seat, players).toLowerCase()}`;
const percent = (x: number) => `${Math.round(x * 100)}%`;
const count = (n: number, word: string) =>
  `${['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'][n] ?? n} ${word}${n === 1 ? '' : 's'}`;
const RANK = ['ace', 'king', 'queen', 'jack', 'ten', 'nine', 'eight', 'seven', 'six', 'five', 'four', 'three', 'two'];
const plural = (rank: number) => (RANK[rank] === 'six' ? 'sixes' : `${RANK[rank]}s`);

function traits(hand: number) {
  const [row, col] = [Math.floor(hand / 13), hand % 13];
  const [high, low] = [Math.min(row, col), Math.max(row, col)];
  const suited = col > row;
  const pair = row === col;
  const gap = low - high;
  return {
    high,
    low,
    suited,
    pair,
    gap,
    connected: !pair && gap <= 2 && high >= 3,
    broadway: !pair && low <= 4,
    ace: high === 0 && !pair,
  };
}

/** what the hand itself brings */
function asset(hand: number): string {
  const t = traits(hand);
  if (t.pair)
    return t.high <= 2
      ? `Pocket ${plural(t.high)}: {+a premium pair+}`
      : t.high <= 5
        ? `Pocket ${plural(t.high)}: {+often the best hand now+}`
        : `Pocket ${plural(t.high)}: {+a set wins a big pot+}`;
  if (t.ace && t.low === 1) return `Ace-king${t.suited ? ' suited' : ''}: {+beats every unpaired hand+}`;
  if (t.ace && t.suited)
    return t.low >= 9 ? 'Suited low ace: {+best flush or a straight+}' : 'Suited ace: {+top pair or the best flush+}';
  if (t.ace) return t.low <= 4 ? 'Big ace: {+top pair, good kicker+}' : 'Often ahead, but {-the kicker is weak-}';
  if (t.broadway)
    return t.suited ? 'Suited high cards: {+pairs, straights, flushes+}' : 'High cards: {+good top pairs+}';
  if (t.suited && t.connected) return 'Suited and connected: {+straights and flushes+}';
  if (t.suited) return t.high <= 2 ? `Suited ${RANK[t.high]}: {+a high flush+}` : 'Suited, but {-only as a backup-}';
  if (t.connected) return 'Connected: {+can make straights+}';
  return t.high <= 3 ? `A ${RANK[t.high]} with {-a weak kicker-}` : '{-Rarely more than a weak pair-}';
}
/** why the hand is hard to play */
function flaw(hand: number, tight: boolean): string {
  const t = traits(hand);
  if (t.pair) return t.high <= 4 ? '{-Often up against a bigger pair-}' : '{-A set comes only one time in eight-}';
  if (t.ace && !t.suited) return tight ? '{-A bigger ace often has you beaten-}' : '{-The kicker is too weak-}';
  if (!t.suited && t.low <= 6 && t.high <= 3)
    return tight ? '{-Better high cards beat your pairs-}' : '{-The kicker loses too often-}';
  if (t.suited) return t.connected ? '{-Straights and flushes come too rarely-}' : '{-A flush comes too rarely-}';
  return '{-Too few strong pairs, straights or flushes-}';
}

export function explain({s, hand, options, best, equity, rivals, lead, width, stack}: Facts): {
  label: string;
  reason: string;
  details: string[];
} {
  const {players, seat} = s;
  const t = traits(hand);
  const pick = options[best];
  const passive = options.find((option) => option.type === 'call' || option.type === 'check')!;
  const cost = passive.to - s.bets[seat];
  const needed = cost > 0 ? cost / (s.pot + cost) : 0;
  const raiser = s.raisers.at(-1);
  const behind = s.live.filter((live, i) => live && i !== seat && !s.acted[i]).length;
  const who = raiser === undefined ? '' : the(raiser, players);
  const rank = s.raisers.length;
  const tight = (width ?? 1) < 0.16;
  const last =
    players === 2
      ? seat === 0
      : raiser === undefined
        ? seat === players - 3
        : order(seat, players) > order(raiser, players);
  const me = seatName(seat, players);

  const label =
    rank === 0
      ? s.limpers.length
        ? `${me} against ${count(s.limpers.length, 'limper').toLowerCase()}`
        : `${me}, first to enter`
      : `${me} facing ${s.jam ? 'an all-in' : rank === 1 ? 'a raise' : rank === 2 ? 'a 3-bet' : rank === 3 ? 'a 4-bet' : 'a 5-bet'} from ${who}${s.callers.length ? ' and a call' : ''}`;

  let reason: string;
  if (pick.type === 'check') reason = 'Free, and too weak to raise.';
  else if (rank === 0 && !s.limpers.length) {
    if (pick.type === 'raise')
      reason =
        behind <= 3 && (t.low > 6 || !t.suited) && !t.pair && t.low > 4
          ? `{+Steal the blinds+}: only ${count(behind, 'player').toLowerCase()} left.`
          : `${asset(hand)}.`;
    else if (pick.type === 'call') reason = 'Cheap to call, too weak to raise every time.';
    else reason = `${flaw(hand, behind > 4)}.`;
  } else if (rank === 0) {
    if (pick.type === 'raise') reason = '{+Limpers are usually weak+}: play a bigger pot.';
    else if (pick.type === 'call') reason = `${asset(hand)}.`;
    else reason = `${flaw(hand, false)}.`;
  } else if (pick.type === 'raise') {
    const value = lead !== null && lead > (rank === 1 ? 0.55 : 0.5);
    if (t.ace && t.low === 1) reason = `${asset(hand)}.`;
    else if (value) reason = `{+Value+}: ahead of what ${who} raises.`;
    else if (t.ace || t.high <= 1) reason = `{+Bluff+}: your ${RANK[t.high]} makes their top hands rarer.`;
    else reason = '{+Bluff+}: many fold, and it can still improve.';
  } else if (pick.type === 'call') {
    if (s.jam) reason = `{+Good price+}: you win ${percent(equity ?? 0)}, need ${percent(needed)}.`;
    else if (t.pair && t.high > 5) reason = `${asset(hand)}.`;
    else if (seat === players - 1 && rank === 1)
      reason = `{+Cheap with a blind in+}: you need only ${percent(needed)}.`;
    else if (lead !== null && lead > 0.52) reason = 'Ahead, but {+a raise folds out worse hands+}.';
    else reason = `${asset(hand)}.`;
  } else if (s.jam) reason = `{-Too expensive-}: you win ${percent(equity ?? 0)}, need ${percent(needed)}.`;
  else reason = `${flaw(hand, tight)}.`;
  const solvedShort = stack <= ALL_IN_OR_FOLD && rank === 0 && !s.limpers.length;
  if (solvedShort)
    reason = pick.type === 'raise' ? 'All in or fold: {+strong enough+}.' : 'All in or fold: {-too weak-}.';
  else if (stack < SHORT && !s.jam) reason += ' {-Rough guide-}: short stacks.';

  const details: string[] = [];
  const second = options.filter((option) => option !== pick).sort((a, b) => b.freq - a.freq)[0];
  if (second && second.freq >= 0.2)
    details.push(
      `Mix it up: ${percent(pick.freq)} ${verb(pick.type)} and ${percent(second.freq)} ${verb(second.type)}.`,
    );
  if (pick.type === 'call' && rank === 1 && seat === players - 1 && !s.jam && !reason.startsWith(asset(hand)))
    details.push(`${asset(hand)}.`);
  // a small pair calls a raise for its set alone: 1 in 8.5, so that is what the call must bring back
  if (rank > 0 && !s.jam && t.pair && t.high > 5 && cost > 0 && pick.type !== 'raise')
    details.push(`To pay by itself, a set must win about ${size(8.5 * cost)} big blinds.`);
  if (pick.type === 'raise') {
    const to = `${size(pick.to)} big blinds`;
    if (pick.allIn) details.push('All in: a smaller raise would commit you anyway.');
    else if (rank === 0)
      details.push(`${to}: the usual raise${s.limpers.length ? ', plus some for each limper' : ''}.`);
    else if (!last) details.push(`${to}: bigger, because you act first after the flop.`);
    else
      details.push(
        `${to}: ${rank === 1 && !s.callers.length ? 'about three times the raise' : 'on the smaller side'}, because you act last after the flop.`,
      );
  }
  if (rank > 0 && cost > 0 && !s.jam && equity !== null && rivals > 1)
    details.push(`You beat ${rivals === 2 ? 'both' : `all ${rivals}`} opponents about ${percent(equity)} of the time.`);
  if (rank > 0 && width !== null)
    details.push(`Expect about the top ${percent(Math.max(0.01, width))} of hands from ${who}.`);
  if (rank === 1 && s.callers.length && pick.type === 'raise')
    details.push('The callers rarely have a top hand: {+a big raise wins more often+}.');
  if (rank > 0 && !last && pick.type !== 'raise' && !s.jam)
    details.push('You act first after the flop: {-harder to win-}.');
  if (rank === 0 && !s.limpers.length && pick.type === 'raise' && options.some((option) => option.type === 'call'))
    details.push('Raise, not limp: a limp cannot win the blinds at once.');
  if (stack > ALL_IN_OR_FOLD && (stack < 85 || stack > 115))
    details.push('Worked out for stacks of 100 big blinds: a guide at yours.');
  return {label, reason, details};
}
const order = (seat: number, players: number) => (players === 2 ? 1 - seat : (seat + 2) % players);
const verb = (type: string) => ({fold: 'folding', check: 'checking', call: 'calling', raise: 'raising'})[type];
const size = (x: number) => String(Math.round(x * 10) / 10);
