/* The coach's words after the flop: why the pick is right, further points, and the questions Hints mode asks. Every number
   comes from the same solve as the pick. One or two short sentences at a time; `{+ +}` and `{- -}` mark the words the card
   prints bold (advice.ts). What a picture shows, the words beside it do not repeat. Pure. */
import {
  closeCall,
  type Advice,
  type HintStep,
  type Makeup,
  type Numbers,
  type OptionValue,
  type Picture,
} from './advice.ts';

import type {BetNumbers} from './coach.ts';
import type {Action} from './game.ts';
import {HIGH, LOW, strengthsOn, type Weights} from './hands.ts';
import {flushBlocker, readHolding, type BoardTexture, type Holding} from './holding.ts';
import {idOf} from './cards.ts';
import {nextRandom} from './random.ts';
import type {PlayerView} from './view.ts';

export interface Situation {
  view: PlayerView;
  /** best first */
  options: OptionValue[];
  isCloseCall: boolean;
  numbers: Numbers;
  /** the best bet or raise when it is not the pick */
  betInstead: ({option: OptionValue} & BetNumbers) | null;
  holding: Holding;
  texture: BoardTexture;
  pot: number;
  inPosition: boolean;
  /** still in against you */
  opponents: number;
  /** the most that can still go in after a call */
  moneyBehind: number;
  /** what they can hold now, by hand */
  theirs: Weights;
  own: Weights;
}

export const percent = (share: number) => `${Math.round(share * 100)}%`;
export const dollars = (amount: number) => {
  const rounded = Math.abs(amount) >= 10 ? Math.round(amount) : Math.round(amount * 10) / 10;
  return `${rounded < 0 ? '-' : ''}$${Number.isInteger(rounded) ? Math.abs(rounded).toLocaleString('en-US') : Math.abs(rounded).toFixed(2)}`;
};

export function makeupOf(weights: Weights, board: readonly number[]): Makeup {
  const makeup: Makeup = {strong: 0, topPair: 0, otherPairs: 0, draws: 0, air: 0};
  let total = 0;
  weights.forEach((weight, i) => {
    if (!weight || board.includes(HIGH[i]) || board.includes(LOW[i])) return;
    total += weight;
    const {tier, outs} = readHolding([HIGH[i], LOW[i]], board);
    const group =
      tier === 'two pair or better'
        ? 'strong'
        : tier === 'top pair' || tier === 'overpair'
          ? 'topPair'
          : outs >= 8
            ? 'draws'
            : tier === 'air'
              ? 'air'
              : 'otherPairs';
    makeup[group] += weight;
  });
  if (total) for (const group of Object.keys(makeup) as (keyof Makeup)[]) makeup[group] /= total;
  return makeup;
}

type Words = Pick<Advice, 'why' | 'pictures' | 'details' | 'steps'>;

export function explainPostflop(situation: Situation): Words {
  const {view, options, numbers, holding} = situation;
  const board = view.board.map(idOf);
  const theirs = makeupOf(situation.theirs, board);
  const best = options[0];
  const facing = view.legal.callAmount > 0;
  const bets = best.action.type === 'raise';
  const they = situation.opponents > 1 ? 'the others' : 'they';
  const strengths = strengthsOn(board);
  const average = (weights: Weights) => {
    let [sum, total] = [0, 0];
    weights.forEach((w, i) => ((sum += w * strengths[i]), (total += w)));
    return total ? sum / total : 0.5;
  };
  /** above 0: your possible hands suit this board better than theirs */
  const edge = average(situation.own) - average(situation.theirs);

  const why = whyBest(situation, best, they, theirs);
  const details: string[] = [];
  if (best.action.type === 'raise') details.push(whySize(situation, best, theirs, edge));
  const sizes = equalSizes(situation);
  const passive = options.find((option) => option.action.type !== 'raise');
  const difference = nextBest(options);
  if (!sizes && difference) details.push(difference);
  if (sizes) {
    details.push(sizes);
    if (passive && passive.expectedValue >= best.expectedValue - closeCall(situation.pot))
      details.push(`${capital(actionName(passive))} is worth about as much.`);
  }
  const blocker = blockerOf(situation);
  if (blocker && !why.includes(blocker)) details.push(`${capital(blocker)}.`);
  if (holding.flushCanLose) details.push('Your flush would not be the best one: {-a higher flush beats it-}.');
  const onePair = holding.tier === 'top pair' || holding.tier === 'overpair';
  if (onePair && !best.allIn && situation.moneyBehind > DEEP_POTS * situation.pot)
    details.push(
      `${dollars(situation.moneyBehind)} is left to play for in a ${dollars(situation.pot)} pot: {-one pair rarely wants all of it to go in-}.`,
    );
  if (view.street !== 'river') {
    const spr = situation.moneyBehind / Math.max(1, situation.pot);
    if (situation.moneyBehind > 0 && spr < 1.5)
      details.push(
        `Only ${dollars(situation.moneyBehind)} is left to play for in a ${dollars(situation.pot)} pot: one more bet decides it.`,
      );
    details.push(
      situation.inPosition
        ? 'You act last on every street, so you see what they do before you decide.'
        : 'You act first on every street, so checking more hands protects you.',
    );
  }
  if (situation.opponents > 1)
    details.push(`${situation.opponents} opponents: someone has a real hand more often, so {-bluffs work less-}.`);

  const win: Picture | null =
    numbers.equity === null ? null : {kind: 'win', equity: numbers.equity, needed: numbers.potOdds};
  const hands: Picture = {kind: 'hands', makeup: theirs};
  const outs: Picture | null = holding.outs
    ? {kind: 'outs', cards: [...holding.outCards], ...chancesOf(holding.outs, view.board.length)}
    : null;
  const bet = best.action.type === 'raise' ? {option: best, ...(numbers as BetNumbers)} : situation.betInstead;
  const betting: Picture | null = bet && {
    kind: 'bet',
    action: bet.option.action,
    allIn: bet.option.allIn,
    folds: bet.foldChance,
    winsCalled: bet.equityWhenCalled,
    foldsNeeded: bet.foldsNeeded,
  };
  const pictures = (bets ? [betting, win, outs, hands] : [win, outs, betting, hands]).filter((p) => p !== null);

  const steps: HintStep[] = [
    {
      question: 'How often do you win?',
      choices: numbers.equity === null ? undefined : percentChoices(numbers.equity, view),
      takeaway: {label: 'You win', value: percent(numbers.equity ?? 0)},
      answer: [
        `${capital(holding.name)}${holding.draws.length ? `, plus ${list(holding.draws)}` : ''}.`,
        ...(holding.flushCanLose ? ['{-A higher flush beats it-}.'] : []),
        ...(outs ? [] : [standing(numbers.equity, !facing)]),
      ].join(' '),
      cards: holding.cards,
      picture: outs ?? (facing ? undefined : (win ?? undefined)),
    },
  ];
  if (facing) {
    // short of the whole pot when you are all in for less than the bet
    const winnable = view.legal.callAmount / numbers.potOdds! - view.legal.callAmount;
    steps.push({
      question: 'How often must you win?',
      clue: `It costs ${dollars(view.legal.callAmount)} to win ${dollars(winnable)}.`,
      choices: percentChoices(numbers.potOdds!, view),
      takeaway: {label: 'To call, you need', value: percent(numbers.potOdds!)},
      answer: `${dollars(view.legal.callAmount)} to win ${dollars(winnable)}: win ${percent(numbers.potOdds!)} of the time to break even.`,
      picture: win ?? undefined,
    });
    steps.push({
      question: 'What bets like that?',
      choices: likeliestChoices(theirs),
      takeaway: {label: 'Most often they have', value: GROUP_NAME[groupsBySize(theirs)[0]].toLowerCase()},
      answer: `You beat these hands ${percent(numbers.equity ?? 0)} of the time.`,
      picture: hands,
    });
  } else {
    const edgeSide = Math.abs(edge) < 0.025 ? 1 : edge > 0 ? 0 : 2;
    steps.push({
      question: 'Who does this board suit?',
      // most boards suit the same side, so which end it stands at is drawn
      choices:
        drawnFrom(view, 0) < 0.5
          ? {labels: ['You', 'Both', 'Them'], right: edgeSide}
          : {labels: ['Them', 'Both', 'You'], right: 2 - edgeSide},
      takeaway: {label: 'The board suits', value: ['your hands', 'you both', 'their hands'][edgeSide]},
      answer: `${capital(situation.texture.name)}. ${
        edgeSide === 1
          ? 'It suits both of you about equally.'
          : edgeSide === 0
            ? '{+It suits your hands better+}, so you can bet more of them.'
            : '{-It suits theirs better-}, so a bet needs a good reason.'
      }`,
      cards: view.board,
    });
    if (bet && betting)
      steps.push({
        question: situation.opponents > 1 ? 'How often do they all fold?' : 'How often do they fold?',
        clue: `Say you ${bet.option.allIn ? 'go' : 'bet'} ${sizeName(bet.option, situation)}.`,
        choices: percentChoices(bet.foldChance, view),
        takeaway: {label: 'To a bet, they fold', value: percent(bet.foldChance)},
        answer: `${capital(sizeName(bet.option, situation))}: when called, you win ${percent(bet.equityWhenCalled ?? 0)}.`,
        picture: betting,
      });
  }
  return {why, pictures, details, steps};
}

/** from 0 to 1, drawn from what you see: the same for the same decision */
function drawnFrom(view: PlayerView, salt: number): number {
  const [first, second] = view.hole.map(idOf);
  return nextRandom(((salt * 6 + view.board.length) * 52 + first) * 52 + second)[0];
}
/** the right percent among two others well off it, smallest first. Its place among them is drawn, so the
    same number does not always stand in the same place */
export function percentChoices(share: number, view: PlayerView, prefix = ''): NonNullable<HintStep['choices']> {
  const right = Math.min(99, Math.max(1, Math.round(share * 100)));
  let place = Math.floor(drawnFrom(view, right) * 3);
  // closer together where there is little room below or above, and moved only where there is none
  const room = () => Math.min(place ? (right - 1) / place : 99, place < 2 ? (99 - right) / (2 - place) : 99);
  while (room() < 4) place += right < 50 ? -1 : 1;
  const apart = Math.min(right < 15 ? 6 : 12, Math.floor(room()));
  return {labels: [0, 1, 2].map((i) => `${prefix}${right + (i - place) * apart}%`), right: place};
}
const GROUP_NAME: Record<keyof Makeup, string> = {
  strong: 'Two pair+',
  topPair: 'Top pair',
  otherPairs: 'Small pair',
  draws: 'A draw',
  air: 'Nothing',
};
const groupsBySize = (makeup: Makeup) =>
  (Object.keys(GROUP_NAME) as (keyof Makeup)[]).sort((a, b) => makeup[b] - makeup[a]);
/** the biggest group and the next two, strongest first; one nearly as big would be as good an answer, so it is left out */
function likeliestChoices(makeup: Makeup): HintStep['choices'] {
  const [biggest, ...others] = groupsBySize(makeup);
  const kept = [biggest, ...others.filter((group) => makeup[group] < makeup[biggest] - 0.05).slice(0, 2)];
  const shown = (Object.keys(GROUP_NAME) as (keyof Makeup)[]).filter((group) => kept.includes(group));
  return shown.length < 2
    ? undefined
    : {labels: shown.map((group) => GROUP_NAME[group]), right: shown.indexOf(biggest)};
}

/** from this many pots left to play for, one pair is a small hand for the money */
const DEEP_POTS = 6;

/** the chance that one of the outs comes on the next card, and by the river when two are to come */
function chancesOf(outs: number, boardCards: number): {next: number; byRiver: number | null} {
  const unseen = 50 - boardCards;
  const next = outs / unseen;
  return {next, byRiver: boardCards === 3 ? 1 - (1 - next) * (1 - outs / (unseen - 1)) : null};
}

function blockerOf(s: Situation): string | null {
  const rank = flushBlocker(s.view.hole.map(idOf), s.view.board.map(idOf));
  return rank && `your ${rank} of the flush suit rules out their best flush`;
}

/** when other sizes are as good as the one picked: that the size matters little, and which they are */
function equalSizes({options: [best, ...others], pot}: Situation): string | null {
  if (best.action.type !== 'raise') return null;
  const equal = others
    .filter((option) => option.expectedValue >= best.expectedValue - closeCall(pot))
    .flatMap(({action}) => (action.type === 'raise' ? [action.to] : []))
    .sort((a, b) => a - b);
  if (!equal.length) return null;
  return `The size matters little here: ${list(equal.map(dollars))} ${equal.length > 1 ? 'do' : 'does'} about as well.`;
}

function whyBest(s: Situation, best: OptionValue, they: string, theirs: Makeup): string {
  const {numbers, holding} = s;
  const equity = numbers.equity ?? 0;
  const drawing = holding.outs >= 4 && holding.draws.length > 0;
  const blocker = blockerOf(s);
  switch (best.action.type) {
    case 'raise': {
      const called = numbers.equityWhenCalled ?? 0;
      const folds = numbers.foldChance ?? 0;
      const needed = numbers.foldsNeeded ?? 1;
      if (called >= 0.5) return '{+Value+}: even the hands that call lose to you more often than not.';
      if (drawing && s.view.street !== 'river')
        return `{+Semi-bluff+}: some fold now, and ${holding.outs} outs can win it when ${they} call.`;
      if (blocker && s.view.street === 'river') return `{+Bluff+}: ${blocker}.`;
      if (folds >= needed && called < 0.35)
        return `{+Bluff+}: it profits once ${percent(needed)} fold, and more than that do.`;
      if (s.view.street === 'river') return '{+Bluff+}: this hand rarely wins by checking, but better ones can fold.';
      if (equity < 0.4) return '{+Bluff+}: some fold now, and more give up when you bet again on later cards.';
      return '{+Bet to protect it+}: it folds out hands that could still outdraw you.';
    }
    case 'call': {
      const needed = numbers.potOdds ?? 0;
      if (percent(equity) === percent(needed)) return 'Right at the price: you win about as often as you need.';
      if (blocker && equity >= needed + 0.02) return `{+The price is right+}, and ${blocker}.`;
      if (equity >= needed + 0.02) return '{+The price is right+}: you win more often than you need.';
      if (drawing && s.moneyBehind > 0) return '{+Hitting wins more bets+}, and that makes up for the price.';
      if (equity >= needed - 0.04) return 'Close: you win about as often as you need.';
      return '{+Worth staying+}: later bets and folds make up for the price.';
    }
    case 'fold': {
      const needed = numbers.potOdds ?? 0;
      if (equity < needed && percent(equity) !== percent(needed))
        return '{-Too expensive-}: you win less often than you need.';
      if (s.view.street === 'river') return `Right at the price, and {-a bet this size is rarely a bluff-}.`;
      return "The price looks fine, but {-more bets are coming-} and this hand can't stand them.";
    }
    case 'check': {
      const bet = s.betInstead;
      if (!bet) return 'Nothing to bet for here.';
      if (equity >= 0.7 && theirs.strong + theirs.topPair < 0.35)
        return s.view.street === 'river'
          ? `{+Let them bluff+}: few worse hands would call, but some will bet if you check.`
          : `{+Let them catch up+}: few hands can call now, and checking invites a bluff.`;
      if (equity >= 0.45)
        return (bet.equityWhenCalled ?? 0) >= 0.5
          ? '{+Good enough to win by checking+}: a bet gains nothing more.'
          : `{+Good enough to win, not to bet+}: against the hands that call you win only ${percent(bet.equityWhenCalled ?? 0)}.`;
      if (drawing && s.view.street !== 'river')
        return `{+Take the free card+}: ${holding.outs} outs, and no bet to pay for them.`;
      if (bet.foldChance < bet.foldsNeeded)
        return `{-A bluff fails-}: ${percent(bet.foldChance)} would fold, and it needs ${percent(bet.foldsNeeded)}.`;
      return `Better hands to bluff with exist; this one keeps its chances by checking.`;
    }
  }
}

function whySize(s: Situation, best: OptionValue, theirs: Makeup, edge: number): string {
  const share = potShare(best, s);
  const name = capital(sizeName(best, s));
  const {texture, numbers} = s;
  const strong = (numbers.equityWhenCalled ?? 0) >= 0.5;
  if (best.allIn && best.action.type === 'raise')
    return s.moneyBehind <= 1.2 * s.pot
      ? `All in: with ${dollars(s.moneyBehind)} left to play for, a smaller bet would commit you anyway.`
      : `All in: it makes every hand short of the best face its hardest choice.`;
  if (s.view.toMatch > 0)
    return `${name}: enough to {+charge the hands that call+} without folding out everything worse.`;
  if (share <= 0.45)
    return edge > 0.025
      ? `${name}: you hold the better cards overall, so {+a cheap bet does the job+} and risks little.`
      : `${name}: {+weaker hands still call+}, and little on ${texture.name} needs charging.`;
  if (share <= 0.95)
    return s.view.street !== 'river' && (theirs.draws >= 0.12 || texture.wetness >= 0.45)
      ? `${name}: {+draws have to pay+}${theirs.draws >= 0.05 ? `. They are ${percent(theirs.draws)} of what they can have` : ''}.`
      : `${name}: ${strong ? '{+builds the pot+} while worse pairs still call' : 'big enough that {+middling hands fold+}'}.`;
  return strong
    ? `${name}, more than the pot: they have few hands that beat you, so {+make the callers pay the most+}.`
    : `${name}, more than the pot: it tells the same story as your best hands and {+folds the most+}.`;
}

/** the next option down, in dollars */
function nextBest(options: OptionValue[]): string | null {
  const [best, second] = options;
  if (!second) return null;
  const gap = best.expectedValue - second.expectedValue;
  if (gap < 0.05) return `${capital(actionName(second))} is worth just as much.`;
  return `Next best: ${actionName(second)}, worth ${dollars(gap)} less on average.`;
}

function potShare(option: OptionValue, s: Situation): number {
  return option.action.type === 'raise' ? (option.action.to - s.view.toMatch) / (s.pot + s.view.legal.callAmount) : 0;
}
function sizeName(option: OptionValue, s: Situation): string {
  if (option.action.type !== 'raise') return actionName(option);
  const amount = `$${option.action.to}`;
  if (option.allIn) return `all in for ${amount}`;
  if (s.view.toMatch > 0) return `a raise to ${amount}`;
  return `${amount} (${percent(option.action.to / s.pot)} of the pot)`;
}
const actionName = ({action, allIn}: {action: Action; allIn: boolean}) =>
  ({
    fold: 'folding',
    check: 'checking',
    call: 'calling',
    raise: action.type === 'raise' ? (allIn ? 'going all in' : `making it $${action.to}`) : '',
  })[action.type];

/** `shown`: a picture beside the words has the number */
const standing = (equity: number | null, shown: boolean) => {
  if (equity === null) return '';
  const much = shown ? '' : ` (${percent(equity)})`;
  if (equity >= 0.75) return `{+Well ahead+} of what they can have${much}.`;
  if (equity >= 0.55) return `{+Ahead+} more often than not${much}.`;
  return equity >= 0.4 ? `About even with what they can have${much}.` : `{-Behind-} most of what they can have${much}.`;
};
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const list = (items: string[]) =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

/** what a costly move gives up, for "Sure?" */
export function explainCost(view: PlayerView, action: Action, advice: Advice, cost: number): string {
  const {numbers} = advice;
  const loses = `costs about {-${dollars(cost)}-} on average`;
  if (action.type === 'fold')
    return numbers.equity !== null && numbers.potOdds !== null
      ? `You win about ${percent(numbers.equity)} and only need ${percent(numbers.potOdds)}: folding ${loses}.`
      : `This hand is good enough to play: folding ${loses}.`;
  if (action.type === 'call')
    return numbers.equity !== null && numbers.potOdds !== null && advice.best.type === 'fold'
      ? `You need ${percent(numbers.potOdds)} and win about ${percent(numbers.equity)}: calling ${loses}.`
      : `Calling ${loses} next to the coach's play.`;
  if (action.type === 'check') return `Checking misses value here: it ${loses}.`;
  if (advice.best.type === 'raise' && action.type === 'raise')
    return `${action.to > advice.best.to ? 'That is too big' : 'That is too small'} here: it ${loses}.`;
  return `${view.toMatch ? 'Raising' : 'Betting'} this hand ${loses}.`;
}
