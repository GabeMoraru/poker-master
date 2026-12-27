/* The coach: `advise(view)` weighs every option for the seat to act. Stub: replaced by the solver. */
import type {Advice} from './advice.ts';
import type {Reads} from './reads.ts';
import type {PlayerView} from './view.ts';

export function advise(view: PlayerView, _reads?: Reads): Advice {
  const best = view.legal.canCheck ? ({type: 'check'} as const) : ({type: 'fold'} as const);
  return {
    best,
    options: [{action: best, allIn: false, expectedValue: 0, frequency: 1}],
    isCloseCall: false,
    why: '',
    details: [],
    steps: [],
    numbers: {equity: null, potOdds: null, foldChance: null, foldsNeeded: null, equityWhenCalled: null},
    exploit: null,
    source: 'estimated',
  };
}
