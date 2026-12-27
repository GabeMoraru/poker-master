/* Asks the engine (thinker.worker.ts) for advice and for the bots' moves, one question at a time, in order. */
import type {Advice} from '../model/advice.ts';
import type {Character, Difficulty} from '../model/characters.ts';
import type {Action} from '../model/game.ts';
import type {Reads} from '../model/reads.ts';
import type {PlayerView} from '../model/view.ts';

type Question =
  | {kind: 'advise'; view: PlayerView; reads: Reads; alsoTo?: number}
  | {kind: 'bot'; view: PlayerView; character: Character; difficulty: Difficulty; seed: number};
export type ThinkRequest = Question & {id: number};
export type ThinkReply = {id: number; result: Advice | Action} | {id: number; error: string};

let worker: Worker | undefined;
let lastId = 0;
const waiting = new Map<number, {resolve: (result: never) => void; reject: (error: Error) => void}>();

function ask<Result>(question: Question): Promise<Result> {
  if (!worker) {
    worker = new Worker(new URL('./thinker.worker.ts', import.meta.url), {type: 'module'});
    worker.onmessage = ({data}: MessageEvent<ThinkReply>) => {
      const asked = waiting.get(data.id);
      waiting.delete(data.id);
      if ('error' in data) asked?.reject(new Error(data.error));
      else asked?.resolve(data.result as never);
    };
    // the worker's script failed to load (a new deploy, no network): fail every question instead of waiting forever
    worker.onerror = (event) => {
      for (const {reject} of waiting.values()) reject(new Error(`thinker: ${event.message}`));
      waiting.clear();
      worker = undefined;
    };
  }
  const id = ++lastId;
  const answer = new Promise<Result>((resolve, reject) => waiting.set(id, {resolve, reject}));
  worker.postMessage({...question, id});
  return answer;
}
export const askCoach = (view: PlayerView, reads: Reads, alsoTo?: number) =>
  ask<Advice>({kind: 'advise', view, reads, alsoTo});
export const askBot = (view: PlayerView, character: Character, difficulty: Difficulty, seed: number) =>
  ask<Action>({kind: 'bot', view, character, difficulty, seed});
