/* Runs the coach's engine off the main thread, so the table never stutters while it thinks. */
import {advise} from '../model/coach.ts';
import {botAction} from '../model/bots.ts';
import type {ThinkRequest, ThinkReply} from './thinker.ts';

self.onmessage = ({data}: MessageEvent<ThinkRequest>) => {
  const reply = (answer: ThinkReply) => self.postMessage(answer);
  try {
    const result =
      data.kind === 'advise'
        ? advise(data.view, data.reads, {alsoTo: data.alsoTo})
        : botAction(data.view, data.character, data.difficulty, data.seed);
    reply({id: data.id, result});
  } catch (error) {
    reply({id: data.id, error: error instanceof Error ? `${error.message}\n${error.stack}` : String(error)});
  }
};
