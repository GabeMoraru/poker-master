/* Plain-English reasons for a preflop play: one short sentence each, for someone who knows the rules. */
import type {PreflopOption} from './index.ts';
import type {Situation} from './spot.ts';
import {ALL_IN_OR_FOLD} from './short.ts';
import {SHORT, type Source} from './strategy.ts';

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
  source: Source;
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

/** what the hand itself brings, as the start of a sentence */
function asset(hand: number): string {
  const t = traits(hand);
  if (t.pair)
    return t.high <= 2
      ? `Pocket ${plural(t.high)} are a premium pair`
      : t.high <= 5
        ? `Pocket ${plural(t.high)} are often the best hand before the flop`
        : `Pocket ${plural(t.high)} can win a big pot by hitting a set`;
  if (t.ace && t.low === 1)
    return `Ace-king${t.suited ? ' suited' : ''} beats all unpaired hands and holds back aces and kings`;
  if (t.ace && t.suited)
    return t.low >= 9
      ? 'A suited wheel ace can make the best flush or a straight'
      : 'A strong suited ace can make top pair or the best flush';
  if (t.ace)
    return t.low <= 4
      ? 'A big ace makes top pair with a good kicker'
      : 'An ace high is often ahead, but its kicker is weak';
  if (t.broadway)
    return t.suited
      ? 'Two suited high cards make strong pairs, straights and flushes'
      : 'Two high cards make good top pairs';
  if (t.suited && t.connected) return 'Suited, connected cards make hidden straights and flushes';
  if (t.suited)
    return t.high <= 2
      ? `A suited ${RANK[t.high]} can make a high flush`
      : 'Being suited adds a little, mostly as a backup';
  if (t.connected) return 'Connected cards can make straights';
  return t.high <= 3
    ? `A ${RANK[t.high]} with a weak kicker makes awkward pairs`
    : 'These cards rarely make more than a weak pair';
}
/** why the hand is hard to play */
function flaw(hand: number, tight: boolean): string {
  const t = traits(hand);
  if (t.pair)
    return t.high <= 4
      ? `Pocket ${plural(t.high)} are often up against a bigger pair here`
      : `Pocket ${plural(t.high)} hit a set only one time in eight`;
  if (t.ace && !t.suited)
    return tight
      ? 'A bigger ace is likely to have you beaten when an ace comes'
      : 'The kicker is too weak when an ace comes';
  if (!t.suited && t.low <= 6 && t.high <= 3)
    return tight
      ? 'Better high cards share your ranks and beat your pairs'
      : 'The kicker loses too often when you pair up';
  if (t.suited)
    return t.connected
      ? 'You make straights and flushes too rarely for this price'
      : 'You make a flush too rarely for this price';
  return 'The hand makes too few strong pairs, straights or flushes';
}

export function explain({s, hand, options, best, equity, rivals, lead, width, stack, source}: Facts): {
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

  // a small pair calls a raise for its set alone: 1 in 8.5, so that is what the call must bring back
  const setPrice =
    rank > 0 && !s.jam && t.pair && t.high > 5 && cost > 0
      ? `to pay by itself, this call of ${size(cost)} big blinds must then bring back about ${size(8.5 * cost)} big blinds`
      : null;

  let reason: string;
  if (pick.type === 'check') reason = 'Checking is free, and the hand is not strong enough to build a bigger pot now.';
  else if (rank === 0 && !s.limpers.length) {
    if (pick.type === 'raise')
      reason =
        behind <= 3 && (t.low > 6 || !t.suited) && !t.pair && t.low > 4
          ? `Only ${count(behind, 'player').toLowerCase()} can stop you, so the blinds are worth stealing.`
          : `${asset(hand)}.`;
    else if (pick.type === 'call')
      reason = 'The call is cheap and the hand plays fine, but it is too weak to raise every time.';
    else
      reason = `${flaw(hand, behind > 4)}${behind > 2 ? `, with ${count(behind, 'player').toLowerCase()} still to act` : ''}.`;
  } else if (rank === 0) {
    if (pick.type === 'raise') reason = `Limpers are usually weak: raise to play a bigger pot against fewer of them.`;
    else if (pick.type === 'call') reason = `${asset(hand)}, and the price is low.`;
    else reason = `${flaw(hand, false)}, even at this low price.`;
  } else if (pick.type === 'raise') {
    const value = lead !== null && lead > (rank === 1 ? 0.55 : 0.5);
    if (t.ace && t.low === 1) reason = `${asset(hand)}, so take the lead.`;
    else if (value) reason = `You are ahead of the hands ${who} raises, so make the pot bigger now.`;
    else if (t.ace || t.high <= 1)
      reason = `A bluff that works: your ${RANK[t.high]} makes it less likely that ${who} has a top hand.`;
    else reason = `Raising wins the pot often enough, and the hand can still improve when called.`;
  } else if (pick.type === 'call') {
    if (s.jam)
      reason = `You win about ${percent(equity ?? 0)} of the time and need ${percent(needed)}, so the call pays.`;
    else if (t.pair && t.high > 5) reason = `${asset(hand)}; without one, you can fold cheaply.`;
    else if (seat === players - 1 && rank === 1)
      reason = `You already have a blind in, so winning ${percent(needed)} of the time is enough.`;
    else if (lead !== null && lead > 0.52) reason = `${asset(hand)}; raising would fold out the hands you beat.`;
    else reason = `${asset(hand)}; a call keeps the pot small for now.`;
  } else if (s.jam)
    reason = `You win about ${percent(equity ?? 0)} of the time but need ${percent(needed)} to call an all-in.`;
  else if (setPrice) reason = `A set comes one time in eight: ${setPrice}.`;
  else reason = `${flaw(hand, tight)}${tight ? `, and ${who} has a strong range` : ''}.`;
  const solvedShort = stack <= ALL_IN_OR_FOLD && rank === 0 && !s.limpers.length;
  if (solvedShort)
    reason = `With so few chips it is all in or fold, and this hand is ${pick.type === 'raise' ? 'strong enough' : 'too weak'}.`;
  else if (stack < SHORT && !s.jam) reason += ' {-A rough guide-}: the stacks are short.';

  const details: string[] = [];
  const second = options.filter((option) => option !== pick).sort((a, b) => b.freq - a.freq)[0];
  const gap = second ? pick.ev - second.ev : 0;
  if (second && second.freq >= 0.2)
    details.push(
      `Balanced play mixes here: ${verb(pick.type)} ${percent(pick.freq)}, ${verb(second.type)} ${percent(second.freq)} of the time.`,
    );
  else if (second && gap < 0.1) details.push(`It is close: ${verb(second.type)} is worth almost the same.`);
  if (pick.type === 'call' && rank === 1 && seat === players - 1 && !s.jam && !reason.startsWith(asset(hand)))
    details.push(`${asset(hand)}.`);
  if (setPrice && pick.type === 'call') details.push(`A set comes one time in eight: ${setPrice}.`);
  if (pick.type === 'raise') {
    if (pick.allIn && rank === 0)
      details.push('After a smaller raise, folding would give up too much of your stack, so move all-in.');
    else if (pick.allIn)
      details.push(`A smaller raise would commit too much of your stack to fold later, so move all-in.`);
    else if (rank === 0 && !s.limpers.length)
      details.push(`${size(pick.to)} big blinds is a normal opening raise: enough to thin the field.`);
    else if (rank === 0)
      details.push(`${size(pick.to)} big blinds: a normal raise plus a little more for each limper.`);
    else
      details.push(
        `Make it ${size(pick.to)} big blinds, ${last ? 'about three times the raise because you act last after the flop' : 'bigger than usual because you act first after the flop'}.`.replace(
          'about three times the raise',
          rank === 1 && !s.callers.length ? 'about three times the raise' : 'on the smaller side',
        ),
      );
  }
  if (rank > 0 && cost > 0 && !s.jam && equity !== null)
    details.push(
      `Calling costs ${size(cost)} to win ${size(s.pot)}: you need ${percent(needed)}, and would ${
        rivals > 1
          ? `beat ${rivals === 2 ? 'both' : `all ${rivals}`} opponents about ${percent(equity)} of the time`
          : `win about ${percent(equity)} with no more betting`
      }.`,
    );
  if (rank > 0 && width !== null)
    details.push(`Expect ${who} to have roughly the best ${percent(Math.max(0.01, width))} of hands here.`);
  if (rank === 1 && s.callers.length && pick.type === 'raise')
    details.push(`The callers would often have raised their best hands, so a big raise wins the pot more often.`);
  if (rank > 0 && !last && pick.type !== 'raise' && !s.jam)
    details.push('You act first after the flop, which makes middling hands harder to win with.');
  if (rank === 0 && !s.limpers.length && pick.type === 'raise' && options.some((option) => option.type === 'call'))
    details.push('Raise rather than limp: a limp cannot win the blinds at once.');
  if (solvedShort)
    details.push(`Solved for these stacks, with ${behind === 1 ? 'one player' : `${behind} players`} still to act.`);
  else if (stack <= ALL_IN_OR_FOLD)
    details.push('Estimated for these short stacks, from the hands they likely play this way.');
  else if (stack < 85 || stack > 115)
    details.push('This play is worked out for 100 big blinds, so treat it as a guide at your stack.');
  else if (s.callers.length > 1) details.push('With this many players in the pot, the numbers are estimates.');
  else if (source === 'estimated')
    details.push('This line is unusual, so the numbers are estimates from ranges and pot odds.');
  else if (source === 'adjusted')
    details.push('The raise size or line is unusual, so this is adjusted from the closest solved spot.');
  return {label, reason, details};
}
const order = (seat: number, players: number) => (players === 2 ? 1 - seat : (seat + 2) % players);
const verb = (type: string) => ({fold: 'folding', check: 'checking', call: 'calling', raise: 'raising'})[type];
const size = (x: number) => String(Math.round(x * 10) / 10);
