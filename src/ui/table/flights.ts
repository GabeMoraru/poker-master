/* What flies over the felt: cards out to their seats and into the muck, bets into the pot. Each is a Svelte transition
   that only fades with reduced motion, and lies still inside a screen change's slide. */
import {REDUCED_FADE_MS, reducedMotion, screenChangeMs} from '../../lib/motion.ts';
import {cubicIn, cubicOut} from 'svelte/easing';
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

/** a card sailing out from the middle of the table */
export function dealtFrom(node: Element, {to: from, delay = 0}: {to: Point; delay?: number}): TransitionConfig {
  if (reducedMotion.matches) return fade(node, {duration: REDUCED_FADE_MS});
  const {x, y} = offsetTo(node, from);
  return {
    delay: delay + screenChangeMs() * 0.4,
    duration: 380,
    easing: cubicOut,
    css: (t, u) =>
      `transform: translate(${x * u}px, ${y * u}px) rotate(${u * 200}deg) scale(${0.7 + 0.3 * t}); opacity: ${Math.min(1, t * 4)}`,
  };
}
/** folded cards slide a little way to the middle and are gone */
export function tossed(node: Element): TransitionConfig {
  if (reducedMotion.matches || screenChangeMs()) return fade(node, {duration: REDUCED_FADE_MS});
  const table = node.closest('.table')!.getBoundingClientRect();
  const {x, y} = offsetTo(node, {x: table.width / 2, y: table.height * 0.36});
  return {
    duration: 340,
    easing: cubicIn,
    css: (t, u) => `transform: translate(${x * u * 0.5}px, ${y * u * 0.5}px) rotate(${u * 60}deg); opacity: ${t}`,
  };
}
/** a bet swept into the pot when the street ends */
export function chipsToPot(node: Element, pot: Point): TransitionConfig {
  if (reducedMotion.matches || screenChangeMs()) return fade(node, {duration: REDUCED_FADE_MS});
  const {x, y} = offsetTo(node, pot);
  return {
    duration: 420,
    easing: cubicIn,
    css: (t, u) =>
      `transform: translate(${x * u}px, ${y * u}px) scale(${0.6 + 0.4 * t}); opacity: ${Math.min(1, t * 3)}`,
  };
}
