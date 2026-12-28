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
import {evaluate} from './evaluate.ts';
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

const nothing = (): Makeup => ({strong: 0, topPair: 0, otherPairs: 0, draws: 0, air: 0});
/** what they can hold, and what of it `hole` beats as the cards lie (a tie is half beaten) */
export function makeupOf(weights: Weights, board: readonly number[], hole: readonly number[]) {
  const [makeup, beaten] = [nothing(), nothing()];
  const yours = evaluate([...hole, ...board]);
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
    const his = evaluate([HIGH[i], LOW[i], ...board]);
    beaten[group] += his < yours ? weight : his === yours ? weight / 2 : 0;
  });
  if (total)
    for (const group of Object.keys(makeup) as (keyof Makeup)[]) {
      makeup[group] /= total;
      beaten[group] /= total;
    }
  return {makeup, beaten};
}

type Words = Pick<Advice, 'why' | 'pictures' | 'details' | 'steps'>;

export function explainPostflop(situation: Situation): Words {
  const {view, options, numbers, holding} = situation;
  const board = view.board.map(idOf);
  const {makeup: theirs, beaten} = makeupOf(situation.theirs, board, view.hole.map(idOf));
  const best = options[0];
  const facing = view.legal.callAmount > 0;
  const bets = best.action.type === 'raise';
  const strengths = strengthsOn(board);
  const average = (weights: Weights) => {
    let [sum, total] = [0, 0];
    weights.forEach((w, i) => ((sum += w * strengths[i]), (total += w)));
    return total ? sum / total : 0.5;
  };
  /** above 0: your possible hands suit this board better than theirs */
  const edge = average(situation.own) - average(situation.theirs);

  const why = whyBest(situation, best, theirs);
  const details: string[] = [];
  if (best.action.type === 'raise') details.push(whySize(situation, best, theirs, edge));
  const sizes = equalSizes(situation);
  if (sizes) details.push(sizes);
  // every size together
  const mixed = (['check', 'call', 'raise', 'fold'] as const).flatMap((type) => {
    const often = options.reduce((sum, option) => sum + (option.action.type === type ? option.frequency : 0), 0);
    const doing = {check: 'checking', call: 'calling', raise: facing ? 'raising' : 'betting', fold: 'folding'}[type];
    return often >= 0.2 ? [`${percent(often)} ${doing}`] : [];
  });
  if (mixed.length > 1) details.push(`Mix it up: ${list(mixed)}.`);
  const blocker = blockerOf(situation);
  if (blocker && !why.includes(blocker)) details.push(`${capital(blocker)}.`);
  if (holding.flushCanLose) details.push('{-A higher flush beats yours-}.');
  const onePair = holding.tier === 'top pair' || holding.tier === 'overpair';
  if (onePair && !best.allIn && situation.moneyBehind > DEEP_POTS * situation.pot)
    details.push(
      `${dollars(situation.moneyBehind)} behind, ${dollars(situation.pot)} in the pot: {-too much to risk on one pair-}.`,
    );
  if (view.street !== 'river') {
    const spr = situation.moneyBehind / Math.max(1, situation.pot);
    if (situation.moneyBehind > 0 && spr < 1.5)
      details.push(
        `${dollars(situation.moneyBehind)} behind, ${dollars(situation.pot)} in the pot: one more bet decides it.`,
      );
    if (!facing)
      details.push(
        situation.inPosition ? 'You act last: you see their move first.' : 'You act first: check more often.',
      );
  }
  if (situation.opponents > 1) details.push(`${situation.opponents} opponents: {-bluffs work less-}.`);

  const win: (Picture & {kind: 'win'}) | null =
    numbers.equity === null ? null : {kind: 'win', equity: numbers.equity, needed: numbers.potOdds};
  const hands: Picture = {kind: 'hands', makeup: theirs, beaten};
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

  // what a player asks: what am I up against, can I improve, is the call worth it, is a bet worth it
  const youBeat = Object.values(beaten).reduce((sum, share) => sum + share);
  const beats = youBeat >= 0.65 ? 0 : youBeat >= 0.35 ? 1 : 2;
  const steps: HintStep[] = [
    {
      question: facing ? 'What bets here do you beat?' : 'What do you beat now?',
      choices: ordered(['Most', 'About half', 'Little'], beats, view, 1),
      takeaway: {
        label: 'You beat',
        value: ['most of their hands', 'about half their hands', 'little they have'][beats],
      },
      answer: `${capital(holding.name)}: beats {+the green+}.`,
      cards: holding.cards,
      picture: hands,
    },
  ];
  if (outs)
    steps.push({
      question: 'How many outs?',
      clue: `${capital(list(holding.draws))}.`,
      choices: outsChoices(holding.outs, view),
      takeaway: {label: 'Outs', value: String(holding.outs)},
      answer: holding.flushCanLose ? '{-A higher flush beats yours-}.' : '',
      cards: holding.cards,
      picture: outs,
    });
  if (facing && win) {
    // short of the whole pot when you are all in for less than the bet
    const pot = view.legal.callAmount / numbers.potOdds! - view.legal.callAmount;
    steps.push(enoughToCall(view, win, pot));
  }
  if (bet && betting) {
    // as the pick has it: worth it when balanced play bets this hand at least now and then
    const often = options.reduce((sum, option) => sum + (option.action.type === 'raise' ? option.frequency : 0), 0);
    const worth = !bets && often < 0.3 ? 2 : (bet.equityWhenCalled ?? 0) >= 0.5 ? 0 : 1;
    steps.push({
      question: facing ? 'Is a raise worth it?' : 'Is a bet worth it?',
      clue: `Say ${bet.option.allIn ? 'you go ' : ''}${sizeName(bet.option, situation)}.`,
      choices: ordered(['For value', 'As a bluff', 'No'], worth, view, 2),
      takeaway: {label: facing ? 'A raise' : 'A bet', value: ['is for value', 'is a bluff', 'gains nothing'][worth]},
      answer:
        worth === 0
          ? '{+Worse hands call+}.'
          : worth === 2 && (bet.equityWhenCalled ?? 0) >= 0.5 && best.action.type !== 'fold'
            ? `Worse hands call, but ${facing ? 'just calling' : 'checking'} wins as much.`
            : `As a bluff it needs ${percent(bet.foldsNeeded)} to fold.`,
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
/** answers on a scale, from either end: the right one is not always at the same */
export const ordered = (labels: string[], right: number, view: PlayerView, salt: number) =>
  drawnFrom(view, salt) < 0.5 ? {labels, right} : {labels: labels.toReversed(), right: labels.length - 1 - right};
/** the number of outs among two others, fewest first. Its place among them is drawn */
export function outsChoices(outs: number, view: PlayerView): NonNullable<HintStep['choices']> {
  const place = Math.min(Math.floor(drawnFrom(view, 3) * 3), Math.floor((outs - 1) / 2));
  const apart = Math.min(4, place ? Math.floor((outs - 1) / place) : 4);
  return {labels: [0, 1, 2].map((i) => String(outs + (i - place) * apart)), right: place};
}
/** how clearly your chance to win pays for a call */
export function enoughToCall(view: PlayerView, win: Picture & {kind: 'win'}, pot: number): HintStep {
  const spare = win.equity - win.needed!;
  const enough = spare >= 0.08 ? 0 : spare >= -0.03 ? 1 : 2;
  return {
    question: 'Do you win often enough?',
    clue: {kind: 'price', call: view.legal.callAmount, pot},
    choices: ordered(['Easily', 'Just about', 'No'], enough, view, 4),
    takeaway: {label: 'To call', value: `win ${percent(win.equity)}, need ${percent(win.needed!)}`},
    answer: '',
    picture: win,
  };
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
  return rank && `your ${rank} rules out the best flush`;
}

/** when other sizes are as good as the one picked: the bars show which */
function equalSizes({options: [best, ...others], pot}: Situation): string | null {
  if (best.action.type !== 'raise') return null;
  const equal = others.some(
    (option) => option.action.type === 'raise' && option.expectedValue >= best.expectedValue - closeCall(pot),
  );
  return equal ? 'The size matters little here.' : null;
}

function whyBest(s: Situation, best: OptionValue, theirs: Makeup): string {
  const {numbers, holding} = s;
  const equity = numbers.equity ?? 0;
  const drawing = holding.outs >= 4 && holding.draws.length > 0;
  const blocker = blockerOf(s);
  switch (best.action.type) {
    case 'raise': {
      const called = numbers.equityWhenCalled ?? 0;
      const folds = numbers.foldChance ?? 0;
      const needed = numbers.foldsNeeded ?? 1;
      if (called >= 0.5) return '{+Value+}: worse hands still call.';
      if (drawing && s.view.street !== 'river') return `{+Semi-bluff+}: some fold, ${holding.outs} outs if called.`;
      if (blocker && s.view.street === 'river') return `{+Bluff+}: ${blocker}.`;
      if (folds >= needed && called < 0.35) return '{+Bluff+}: enough of them fold.';
      if (s.view.street === 'river') return '{+Bluff+}: better hands can fold.';
      if (equity < 0.4) return '{+Bluff+}: some fold now, more later.';
      return '{+Protection+}: hands that could catch up fold.';
    }
    case 'call': {
      const needed = numbers.potOdds ?? 0;
      if (percent(equity) === percent(needed)) return 'Right at the price.';
      if (blocker && equity >= needed + 0.02) return `{+Good price+}, and ${blocker}.`;
      if (equity >= needed + 0.02) return '{+Good price+}.';
      if (drawing && s.moneyBehind > 0) return '{+Hitting wins more bets+} later.';
      if (equity >= needed - 0.04) return 'Close to the price.';
      return '{+Later bets and folds+} make up for the price.';
    }
    case 'fold': {
      const needed = numbers.potOdds ?? 0;
      if (equity < needed && percent(equity) !== percent(needed)) return '{-Too expensive-}.';
      if (s.view.street === 'river') return '{-A bet this size is rarely a bluff-}.';
      return 'Fair price, but {-more bets are coming-}.';
    }
    case 'check': {
      const bet = s.betInstead;
      if (!bet) return 'Nothing to bet for.';
      if (equity >= 0.7 && theirs.strong + theirs.topPair < 0.35)
        return s.view.street === 'river'
          ? '{+Let them bluff+}: few worse hands call.'
          : '{+Let them catch up+}: few hands call now.';
      if (equity >= 0.45)
        return (bet.equityWhenCalled ?? 0) >= 0.5
          ? '{+Wins by checking+}: a bet gains nothing.'
          : `{+Wins by checking+}: called, you win only ${percent(bet.equityWhenCalled ?? 0)}.`;
      if (drawing && s.view.street !== 'river') return `{+Free card+}: ${holding.outs} outs at no cost.`;
      if (bet.foldChance < bet.foldsNeeded)
        return `{-A bluff fails-}: ${percent(bet.foldChance)} fold, it needs ${percent(bet.foldsNeeded)}.`;
      return '{-Not a hand to bluff with-}.';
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
      ? 'All in: a smaller bet would commit you anyway.'
      : 'All in: {+only the best hands can call easily+}.';
  if (s.view.toMatch > 0) return `${name}: {+charges the callers+}, keeps worse hands in.`;
  if (share <= 0.45)
    return edge > 0.025 ? `${name}: {+a cheap bet does the job+}.` : `${name}: {+weaker hands still call+}.`;
  if (share <= 0.95)
    return s.view.street !== 'river' && (theirs.draws >= 0.12 || texture.wetness >= 0.45)
      ? `${name}: {+draws have to pay+}.`
      : `${name}: ${strong ? '{+worse pairs still call+}' : '{+middling hands fold+}'}.`;
  return strong ? `${name}: {+the callers pay the most+}.` : `${name}: {+folds the most+}.`;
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

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const list = (items: string[]) =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

/** what a costly move gives up, for "Sure?" */
export function explainCost(action: Action, advice: Advice, cost: number): string {
  const what =
    action.type === 'raise' && advice.best.type === 'raise'
      ? `Too ${action.to > advice.best.to ? 'big' : 'small'}: it`
      : {fold: 'Folding', check: 'Checking', call: 'Calling', raise: 'This'}[action.type];
  return `${what} gives up about {-${dollars(cost)}-} on average.`;
}
