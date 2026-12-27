/* The table's sounds, made from scratch so there is nothing to download: clay chips, cards, knuckles on the felt. Each
   recipe returns samples in [-1, 1]. Pure. */
import {makeRandom} from '../model/random.ts';

const SOUNDS = ['chip', 'card', 'flip', 'slide', 'knock'] as const;
export type Recipe = (typeof SOUNDS)[number];
/** takes of each sound: the same one twice in a row sounds like a machine */
export const TAKES = 4;

export function renderSound(name: Recipe, take: number, rate: number): Float32Array {
  const random = makeRandom(1 + take * 31 + SOUNDS.indexOf(name) * 1009);
  const seconds = {chip: 0.09, card: 0.13, flip: 0.09, slide: 0.24, knock: 0.32}[name];
  const out = new Float32Array(Math.ceil(seconds * rate));

  /** a struck body: decaying partials, each [hertz, loudness, seconds to fall to a third] */
  const strike = (at: number, gain: number, partials: number[][]) => {
    const start = Math.round(at * rate);
    for (const [hertz, loudness, decay] of partials) {
      const [turn, phase] = [(2 * Math.PI * hertz) / rate, random() * 0.6];
      for (let i = start; i < out.length; i++) {
        const t = (i - start) / rate;
        out[i] +=
          gain * loudness * Math.sin(turn * (i - start) + phase) * Math.exp(-t / decay) * Math.min(1, t / 0.0004);
      }
    }
  };
  /** air and paper: noise between two frequencies, its loudness following `envelope` (seconds in) */
  const hiss = (low: number, high: number, gain: number, envelope: (t: number) => number) => {
    const smoothing = (hertz: number) => 1 - Math.exp((-2 * Math.PI * hertz) / rate);
    const [a, b] = [smoothing(high), smoothing(low)];
    let [bright, brighter, dull] = [0, 0, 0];
    for (let i = 0; i < out.length; i++) {
      bright += a * (random() * 2 - 1 - bright);
      brighter += a * (bright - brighter);
      dull += b * (brighter - dull);
      out[i] += gain * (brighter - dull) * envelope(i / rate);
    }
  };
  const burst = (at: number, decay: number) => (t: number) => (t < at ? 0 : Math.exp(-(t - at) / decay));
  const swell = (length: number) => (t: number) => (t < length ? Math.sin((Math.PI * t) / length) ** 2 : 0);

  if (name === 'chip') {
    // clay on clay: high, dry and short, with a second, softer touch as it settles
    const pitch = 0.9 + random() * 0.2;
    const clay = [
      [3150 * pitch, 0.5, 0.009],
      [4870 * pitch, 0.42, 0.006],
      [7240 * pitch, 0.24, 0.004],
      [1180 * pitch, 0.3, 0.006],
    ];
    strike(0, 0.7, clay);
    strike(0.013 + random() * 0.012, 0.28, clay);
    hiss(1500, 9000, 0.5, burst(0, 0.002));
  } else if (name === 'card') {
    // pitched across the felt: a short swish, then its edge touches down
    hiss(900, 5200, 0.9, swell(0.085 + random() * 0.015));
    hiss(600, 3000, 0.7, burst(0.088, 0.007));
  } else if (name === 'flip') {
    // a stiff card snapped over
    hiss(1200, 7000, 1.1, burst(0.004, 0.006));
    hiss(500, 2600, 0.7, burst(0.03 + random() * 0.01, 0.012));
  } else if (name === 'slide') {
    hiss(500, 3200, 0.9, swell(0.2 + random() * 0.03));
  } else {
    // a check: two knuckles on padded wood, pitched where a phone's speaker still sounds
    const wood = [
      [180, 0.5, 0.034],
      [420, 0.7, 0.024],
      [780, 0.45, 0.013],
      [1290, 0.2, 0.007],
    ];
    const second = 0.125 + random() * 0.02;
    strike(0, 0.8, wood);
    strike(second, 0.65, wood);
    hiss(150, 1400, 0.8, burst(0, 0.006));
    hiss(150, 1400, 0.6, burst(second, 0.006));
  }
  let peak = 0;
  for (const sample of out) peak = Math.max(peak, Math.abs(sample));
  // same loudness for every take, and no click where it is cut off
  const fade = Math.round(0.006 * rate);
  return out.map((sample, i) => (sample / peak) * Math.min(1, (out.length - 1 - i) / fade));
}
