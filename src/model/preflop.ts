/* Bridges the preflop strategy (src/preflop, amounts in big blinds, seats in acting order) to the game's view. Pure. */
import {idOf} from './cards.ts';
import {CLASS_OF, fromClassWeights, handIndex, type Weights} from './hands.ts';
import type {PublicHand} from './ranges.ts';
// STUB until src/preflop lands
export function preflopWeights(hand: PublicHand, seat: number): Weights {
  const acts = hand.log.filter((a) => a.street === 'preflop' && a.seat === seat);
  const last = acts.at(-1);
  const raised = acts.some((a) => a.type === 'raise');
  const top = !last ? 1 : raised ? 0.28 : 0.45;
  const from = last && !raised && last.type === 'call' ? 0.06 : 0;
  const share = Array.from({length: 169}, (_, c) => {
    const [r, col] = [Math.floor(c / 13), c % 13];
    const [h, l, s] = r === col ? [r, r, 0] : r < col ? [r, col, 1] : [col, r, 0];
    const score = r === col ? 0.05 + r * 0.03 : h * 0.045 + (l - h) * 0.02 + l * 0.02 + (s ? 0 : 0.08);
    return score < top * 0.9 && score >= from ? 1 : last ? 0 : 1;
  });
  return fromClassWeights(share);
}
export const classOfHole = (hole: string[]) => CLASS_OF[handIndex(idOf(hole[0] as never), idOf(hole[1] as never))];
import type {Advice} from './advice.ts';
import type {PlayerView} from './view.ts';
import type {Reads} from './reads.ts';
export function advisePreflopView(view: PlayerView, _reads?: Reads): Advice {
  const best = view.legal.canCheck
    ? ({type: 'check'} as const)
    : view.log.length % 3 !== 1 && view.toMatch < 40
      ? ({type: 'call'} as const)
      : ({type: 'fold'} as const);
  return {
    best,
    options: [{action: best, allIn: false, expectedValue: 0, frequency: 1}],
    isCloseCall: false,
    why: 'Stub.',
    details: [],
    steps: [],
    numbers: {equity: null, potOdds: null, foldChance: null, foldsNeeded: null, equityWhenCalled: null},
    exploit: null,
    source: 'estimated',
  };
}
