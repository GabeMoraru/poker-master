/* The coach's answer for one decision: the contract between the coach (coach.ts), the screen and the tests. Its words
   are plain text with two marks the card prints bold: `{+good for you+}` and `{-bad for you-}`. Money is dollars. */
import type {Action} from './game.ts';
import type {Card} from './cards.ts';

export interface OptionValue {
  action: Action;
  allIn: boolean;
  /** dollars won on average from here on, compared with folding now (folding is 0) */
  expectedValue: number;
  /** how often balanced play picks it with this hand, 0..1 */
  frequency: number;
}

/** what share of a player's possible hands is what */
export interface Makeup {
  strong: number;
  topPair: number;
  otherPairs: number;
  draws: number;
  air: number;
}

/** something the coach draws instead of saying it (ui/table/Picture.svelte). Shares are 0..1. */
export type Picture =
  /** your chance to win at showdown, against the share a call needs */
  | {kind: 'win'; equity: number; needed: number | null}
  /** what happens to the best bet or raise: they fold, or call and you win or lose. Needs `foldsNeeded` as a pure bluff */
  | {kind: 'bet'; action: Action; allIn: boolean; folds: number; winsCalled: number | null; foldsNeeded: number}
  /** the price of a call: what it costs, and what it can win */
  | {kind: 'price'; call: number; pot: number}
  /** whose possible hands suit the board: -1 all theirs, 1 all yours, and within `even` of 0 both alike */
  | {kind: 'board'; edge: number; even: number}
  /** what they can hold */
  | {kind: 'hands'; makeup: Makeup}
  /** cards still to come that complete a draw, and the chance one of them comes next, or by the river (null on the turn) */
  | {kind: 'outs'; cards: Card[]; next: number; byRiver: number | null}
  /** the 169 starting hands (row * 13 + column, ranks ace to two, suited above the diagonal), and how often each raises
      or only calls or checks. `whose`: yours from this seat, or what the raiser can have. `hand`: your own, to ring. */
  | {kind: 'range'; whose: 'you' | 'raiser'; raise: number[]; stay: number[]; hand: number | null};

export interface HintStep {
  /** a question a good player asks here, ending in "?" */
  question: string;
  /** what you need to know to answer it, shown with the question */
  clue?: string | Picture;
  /** answers to pick from; without them you think it over and turn the answer up */
  choices?: {labels: string[]; right: number};
  /** what neither the picture nor the right choice says; empty when they say it all */
  answer: string;
  /** the answer in a word or a number, kept for the end, where the clues stand together */
  takeaway: {label: string; value: string};
  /** cards the step is about, lit while it shows */
  cards?: Card[];
  /** drawn with the answer */
  picture?: Picture;
}

/** the numbers behind the words, for the card's table and the tests; null where they do not apply */
export interface Numbers {
  /** chance to win at showdown against what the others can hold now, 0..1 */
  equity: number | null;
  /** the share of the final pot a call costs: the equity it needs, 0..1 */
  potOdds: number | null;
  /** how often the best bet or raise makes everyone fold, 0..1 */
  foldChance: number | null;
  /** how often it must, to profit with no other way to win, 0..1 */
  foldsNeeded: number | null;
  /** equity against the hands that call the best bet or raise, 0..1 */
  equityWhenCalled: number | null;
}

/** a play that beats the balanced one because of what an opponent has shown at this table */
export interface Exploit {
  action: Action;
  /** the opponent it is aimed at */
  seat: number;
  /** what it has done here, without its name: "folded to 7 of 9 bets" */
  seen: string;
  /** why that makes this play better */
  lesson: string;
  /** dollars it gains on the balanced play against this opponent */
  gain: number;
}

export interface Advice {
  best: Action;
  /** every option weighed, best first */
  options: OptionValue[];
  /** the top options are worth about the same */
  isCloseCall: boolean;
  /** the reason for `best` in a few words, without naming it: one line of the card, beside a picture */
  why: string;
  /** the decision in pictures, the one that explains `best` first */
  pictures: Picture[];
  /** further points, most important first (Optimal mode's "more") */
  details: string[];
  /** Hints mode's walk from what to notice to what to do. It never says the move: that is yours to find, and follows */
  steps: HintStep[];
  numbers: Numbers;
  exploit: Exploit | null;
  /** solved: from a solver for this very spot; adjusted: a solved spot close to it; estimated: several opponents or an
      unusual line, worked out from ranges and pot odds */
  source: 'solved' | 'adjusted' | 'estimated';
}

export type Tone = 'good' | 'bad' | 'plain';
export interface ToneSegment {
  tone: Tone;
  text: string;
}
const TONE_MARK = /\{([+-])(.*?)\1\}/g;

/** splits coach text into plain, good and bad runs; a stray or unclosed mark throws */
export function toneSegments(text: string): ToneSegment[] {
  const segments: ToneSegment[] = [];
  let plainStart = 0;
  const pushPlain = (plain: string) => {
    if (/\{[+-]|[+-]\}/.test(plain)) throw new Error(`toneSegments: unbalanced mark in "${text}"`);
    if (plain) segments.push({tone: 'plain', text: plain});
  };
  for (const match of text.matchAll(TONE_MARK)) {
    pushPlain(text.slice(plainStart, match.index));
    segments.push({tone: match[1] === '+' ? 'good' : 'bad', text: match[2]});
    plainStart = match.index + match[0].length;
  }
  pushPlain(text.slice(plainStart));
  return segments;
}

/** options within this share of the pot of each other are as good as equal */
export const CLOSE_CALL_POT_SHARE = 0.02;
/** ...and never finer than this many dollars */
const CLOSE_CALL_DOLLARS = 0.25;
export const closeCall = (pot: number) => Math.max(CLOSE_CALL_DOLLARS, CLOSE_CALL_POT_SHARE * pot);
export const sameAction = (a: Action, b: Action) =>
  a.type === b.type && (a.type !== 'raise' || b.type !== 'raise' || a.to === b.to);

/** what an option is worth, reading between the coach's sizes for a size of your own */
export function valueOf(advice: Advice, action: Action): number | null {
  const exact = advice.options.find((option) => sameAction(option.action, action));
  if (exact) return exact.expectedValue;
  if (action.type !== 'raise') return null;
  const sizes = advice.options
    .flatMap((o) => (o.action.type === 'raise' ? [{to: o.action.to, value: o.expectedValue}] : []))
    .sort((a, b) => a.to - b.to);
  if (!sizes.length) return null;
  const above = sizes.findIndex((size) => size.to > action.to);
  if (above === 0) return sizes[0].value;
  // shortcut: past the biggest size weighed, each extra dollar is taken to cost 5 cents; after the flop the app asks for
  // the real value instead (WeighOptions.alsoTo), so this only judges oversized raises before it
  if (above < 0) return sizes.at(-1)!.value - 0.05 * (action.to - sizes.at(-1)!.to);
  const [low, high] = [sizes[above - 1], sizes[above]];
  return low.value + ((high.value - low.value) * (action.to - low.to)) / (high.to - low.to);
}
