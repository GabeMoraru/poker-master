/* Plays the table's sounds (foley.ts), timed with what moves. iPhone: Web Audio starts at a tap, mixes with music that
   is playing, and the silent switch mutes it. */
import {renderSound, TAKES, type Recipe} from './foley.ts';
import {settings} from './settings.svelte.ts';
import {table} from './tableState.svelte.ts';

/** sweep: bets pulled into the pot; push: the pot to its winner. Both are many chips. */
export type Sound = Recipe | 'sweep' | 'push';
const LOUDNESS: Record<Sound, number> = {
  chip: 0.4,
  card: 0.26,
  flip: 0.28,
  slide: 0.22,
  knock: 0.6,
  sweep: 0.2,
  push: 0.28,
};
/** the same sound asked for twice within this is one sound: three flop cards turned as one */
const SAME_MS = 25;
/** later than this it no longer belongs to what is seen */
const TOO_LATE_MS = 120;

let context: AudioContext | undefined;
const takes = new Map<Recipe, AudioBuffer[]>();
const lastAt = new Map<Sound, number>();

export function unlockSoundOnTap() {
  addEventListener(
    'click',
    () => {
      if (settings.sound) start();
    },
    {capture: true},
  );
}
function start(): AudioContext | undefined {
  if (!('AudioContext' in window)) return undefined;
  if (!context) {
    const session = (navigator as Navigator & {audioSession?: {type: string}}).audioSession;
    if (session) session.type = 'ambient';
    context = new AudioContext();
  }
  // also after a call or a trip to another app, which stop it
  if (context.state !== 'running') context.resume().catch(() => {});
  return context;
}
function buffersOf(name: Recipe, audio: AudioContext): AudioBuffer[] {
  let buffers = takes.get(name);
  if (!buffers) {
    buffers = Array.from({length: TAKES}, (_, take) => {
      const samples = renderSound(name, take, audio.sampleRate);
      const buffer = audio.createBuffer(1, samples.length, audio.sampleRate);
      buffer.getChannelData(0).set(samples);
      return buffer;
    });
    takes.set(name, buffers);
  }
  return buffers;
}

/** `times`: how many chips land */
export function play(sound: Sound, {delay = 0, times = 1}: {delay?: number; times?: number} = {}) {
  // no sound before the first tap; none for a hand you asked to skip
  if (!settings.sound || !context || document.hidden || table.skipping) return;
  const due = performance.now() + delay;
  if (Math.abs(due - (lastAt.get(sound) ?? -Infinity)) < SAME_MS) return;
  lastAt.set(sound, due);
  const audio = context;
  const ready = audio.state === 'running' ? Promise.resolve() : audio.resume();
  ready.then(() => schedule(audio, sound, due - performance.now(), times)).catch(() => {});
}
function schedule(audio: AudioContext, sound: Sound, inMs: number, times: number) {
  if (inMs < -TOO_LATE_MS) return;
  const start = audio.currentTime + Math.max(0, inMs) / 1000;
  const many = sound === 'sweep' ? 9 : sound === 'push' ? 16 : Math.min(times, 7);
  const recipe = sound === 'sweep' || sound === 'push' ? 'chip' : sound;
  const buffers = buffersOf(recipe, audio);
  let at = start;
  for (let i = 0; i < many; i++) {
    const source = audio.createBufferSource();
    source.buffer = buffers[Math.floor(Math.random() * buffers.length)];
    source.playbackRate.value = 0.94 + Math.random() * 0.12;
    const volume = audio.createGain();
    volume.gain.value = LOUDNESS[sound] * (0.7 + Math.random() * 0.3);
    source.connect(volume).connect(audio.destination);
    source.start(at);
    at += 0.018 + Math.random() * 0.03;
  }
}
