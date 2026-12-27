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

export interface HintStep {
  /** a question a good player asks here, ending in "?" */
  question: string;
  answer: string;
  /** cards the step is about, lit while it shows */
  cards?: Card[];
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
  text: string;
  /** dollars it gains on the balanced play against this opponent */
  gain: number;
}

export interface Advice {
  best: Action;
  /** every option weighed, best first */
  options: OptionValue[];
  /** the top options are worth about the same */
  isCloseCall: boolean;
  /** a short reason for `best`, without naming it */
  why: string;
  /** further points, most important first (Optimal mode's "more") */
  details: string[];
  /** Hints mode's walk from what to notice to what to do; the move itself follows the last one */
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
