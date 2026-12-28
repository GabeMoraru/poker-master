/* What flies over the felt: cards out to their seats and into the muck, bets into the pot, the pot to its winner. Each is a Svelte transition
   that only fades with reduced motion, and lies still inside a screen change's slide. */
import {OPENING_DEAL_SLIDE_FRACTION, REDUCED_FADE_MS, reducedMotion, screenChangeMs} from '../../lib/motion.ts';
import {BEAT_MS} from '../../app/pace.svelte.ts';
import {play} from '../../app/sound.ts';
import {cubicIn, cubicInOut, cubicOut} from 'svelte/easing';
import {fade, type TransitionConfig} from 'svelte/transition';

interface Point {
  x: number;
  y: number;
}
/** from the element's center to a point on the table */
function offsetTo(node: Element, point: Point) {
  const table = node.closest('.table')!.getBoundingClientRect();
  const box = node.getBoundingClientRect();
  return {
    x: table.left + point.x - (box.left + box.width / 2),
    y: table.top + point.y - (box.top + box.height / 2),
  };
}

const CARD_FLIGHT_MS = 380;
/** a new hand's cards wait for most of the screen's slide */
const openingDelay = () => screenChangeMs() * OPENING_DEAL_SLIDE_FRACTION;
/** the last hand's cards are mostly off the felt before the next ones come out */
const CLEAR_MS = 240;
/** cards go out one at a time from the seat after the button, twice round: when this one leaves */
export const dealDelay = (
  seat: number,
  card: number,
  {button, players, handNumber}: {button: number; players: number; handNumber: number},
) => (handNumber > 1 ? CLEAR_MS : 0) + (((seat - button - 1 + players) % players) + card * players) * (320 / players);
/** when a card that flies out after `delay` turns over: as it comes in to land, but not inside a screen's slide, whose
    snapshot in WebKit shows a turning card's wrong side */
export const turnDelay = (delay: number) => Math.max(delay + openingDelay() + CARD_FLIGHT_MS * 0.55, screenChangeMs());

/** a card sailing out from the middle of the table; `still`: it was already there */
export function dealtFrom(
  node: Element,
  {from, delay = 0, still = false}: {from: Point; delay?: number; still?: boolean},
): TransitionConfig {
  if (still) return {duration: 0};
  play('card', {delay: delay + openingDelay()});
  if (reducedMotion.matches) return fade(node, {delay, duration: REDUCED_FADE_MS});
  const {x, y} = offsetTo(node, from);
  return {
    delay: delay + openingDelay(),
    duration: CARD_FLIGHT_MS,
    easing: cubicOut,
    css: (t, u) =>
      `transform: translate(${x * u}px, ${y * u}px) rotate(${u * 200}deg) scale(${0.7 + 0.3 * t}); opacity: ${Math.min(1, t * 4)}`,
  };
}
/** folded cards slide a little way to the middle, turning by `turn` degrees, and are gone */
export function tossed(node: Element, turn = 60): TransitionConfig {
  if (reducedMotion.matches || screenChangeMs()) return fade(node, {duration: REDUCED_FADE_MS});
  const table = node.closest('.table')!.getBoundingClientRect();
  const {x, y} = offsetTo(node, {x: table.width / 2, y: table.height * 0.36});
  return {
    duration: CLEAR_MS,
    easing: cubicIn,
    css: (t, u) => `transform: translate(${x * u * 0.5}px, ${y * u * 0.5}px) rotate(${u * turn}deg); opacity: ${t}`,
  };
}
/** a bet pushed out from the player's chips */
export const BET_MS = 300;
export function betOut(node: Element, from: Point): TransitionConfig {
  if (screenChangeMs()) return {duration: 0};
  if (reducedMotion.matches) return fade(node, {duration: REDUCED_FADE_MS});
  const {x, y} = offsetTo(node, from);
  return {
    duration: BET_MS,
    easing: cubicOut,
    css: (t, u) =>
      `transform: translate(${x * u}px, ${y * u}px) scale(${0.7 + 0.3 * t}); opacity: ${Math.min(1, t * 3)}`,
  };
}
/** a folded hand slid face down into the muck, which holds it from then on */
export const MUCK_MS = 320;
export function mucked(node: Element, muck: Point): TransitionConfig {
  if (reducedMotion.matches || screenChangeMs()) return fade(node, {duration: REDUCED_FADE_MS});
  const {x, y} = offsetTo(node, muck);
  return {
    duration: MUCK_MS,
    easing: cubicInOut,
    css: (t, u) => `transform: translate(${x * u}px, ${y * u}px) rotate(${u * 150}deg) scale(${0.75 + 0.25 * t})`,
  };
}
const FLOP_MS = 780;
/** the flop: three cards put down as one pile on the first spot, turned over together, then spread; `along`: this
    card's way from the pile to its own spot */
export function flopSpread(
  node: Element,
  {from, delay, along}: {from: Point; delay: number; along: number},
): TransitionConfig {
  if (reducedMotion.matches) return fade(node, {delay, duration: REDUCED_FADE_MS});
  const {x, y} = offsetTo(node, from);
  return {
    delay,
    duration: FLOP_MS,
    css: (t) => {
      const flown = cubicOut(Math.min(1, t / 0.4));
      const spread = cubicInOut(Math.max(0, (t - 0.62) / 0.38));
      const at = [(x + along) * (1 - flown) - along * (1 - spread), y * (1 - flown)];
      return `transform: translate(${at[0]}px, ${at[1]}px) scale(${0.7 + 0.3 * flown}); opacity: ${Math.min(1, flown * 4)}`;
    },
  };
}
/** the pot, or a winner's share of it, pushed over to the winner */
export function potToWinner(node: Element, pot: Point): TransitionConfig {
  if (screenChangeMs()) return {duration: 0};
  play('push', {delay: BEAT_MS.pay * 0.35});
  if (reducedMotion.matches) return fade(node, {duration: REDUCED_FADE_MS});
  const {x, y} = offsetTo(node, pot);
  return {duration: BEAT_MS.pay, easing: cubicInOut, css: (_, u) => `transform: translate(${x * u}px, ${y * u}px)`};
}
/** one chip of a pot you won, tossed in an arc onto your stack: `index` of `count`, the last one landing as the pot is paid */
export function chipToYou(
  node: Element,
  {pot, index, count}: {pot: Point; index: number; count: number},
): TransitionConfig {
  if (reducedMotion.matches || screenChangeMs()) return {duration: 0};
  const duration = 460;
  const lastLeaves = BEAT_MS.pay + BEAT_MS.yourChips - duration;
  const {x, y} = offsetTo(node, pot);
  // each takes its own way over
  const height = 34 + ((index * 17) % 30);
  return {
    delay: count > 1 ? (lastLeaves * index) / (count - 1) : lastLeaves,
    duration,
    css: (t) => {
      const left = 1 - cubicInOut(t);
      return `transform: translate(${x * left}px, ${y * left - Math.sin(Math.PI * t) * height}px) rotate(${left * (index % 2 ? 300 : -300)}deg); opacity: ${Math.min(1, t * 8, (1 - t) * 10)}`;
    },
  };
}
/** a bet swept into the pot when the street ends */
export function chipsToPot(node: Element, pot: Point): TransitionConfig {
  if (reducedMotion.matches || screenChangeMs()) return fade(node, {duration: REDUCED_FADE_MS});
  const {x, y} = offsetTo(node, pot);
  return {
    duration: BEAT_MS.sweep,
    easing: cubicIn,
    css: (t, u) =>
      `transform: translate(${x * u}px, ${y * u}px) scale(${0.6 + 0.4 * t}); opacity: ${Math.min(1, t * 3)}`,
  };
}
