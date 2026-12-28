// Watches everything the page paints and notes whatever changes without an animation. It knows nothing of the app's parts,
// so a part added later is watched too.

/** Runs in the page. Once a frame it compares what is painted with the frame before: whatever appeared, disappeared, moved,
    or changed its words or colors must have an animation or transition running, on itself or on something it sits in; and
    whatever leaves the page must have been animated out, or left inside something that was moving. With reduced motion things may jump, but must still fade in and out. */
function watch() {
  const STYLES = ['opacity', 'color', 'backgroundColor', 'backgroundImage', 'boxShadow', 'outlineColor', 'fill'];
  const JUMP_PX = 8;
  /** on a slow machine an animation can count as over a frame before its last step is painted */
  const GRACE_FRAMES = 2;
  const jumpsAllowed = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const watcher = (globalThis.motionWatch = {found: new Set(), during: '', frames: 0});

  let frame = 0;
  /** the last frame each element was seen animating in; the elements animated out */
  const animated = new WeakMap();
  const leaving = new WeakSet();
  const humming = new WeakSet();
  const note = (element) => element && animated.set(element, frame);
  const {animate} = Element.prototype;
  Element.prototype.animate = function (frames, options) {
    note(this);
    // Svelte makes an element inert as it plays its exit; an exit made by hand holds its last frame until it is removed
    if (this.inert || options?.fill === 'forwards') leaving.add(this);
    const animation = animate.call(this, frames, options);
    animation.addEventListener('finish', () => note(this));
    return animation;
  };
  // the end too: on a slow machine a short one can run its course between two frames
  for (const event of ['transitionrun', 'transitionend', 'animationstart', 'animationend'])
    document.addEventListener(event, ({target}) => note(target), true);

  const isAnimated = (chain, since) => chain.some((element) => animated.get(element) >= since);

  /** everything painted now, by element */
  function look() {
    const painted = new Map();
    /** each element's opacity with its ancestors', and how far the boxes it sits in are scrolled */
    const seen = new Map([[document.body, {opacity: 1, scrolled: 0, chain: [document.body]}]]);
    for (const element of document.body.querySelectorAll('*')) {
      const parent = seen.get(element.parentElement);
      if (!parent) continue;
      const style = getComputedStyle(element);
      const opacity = parent.opacity * style.opacity;
      const clippedAway = style.clipPath === 'inset(50%)';
      if (style.display === 'none' || clippedAway) continue;
      const chain = [element, ...parent.chain];
      seen.set(element, {opacity, scrolled: parent.scrolled + element.scrollTop, chain});
      if (opacity < 0.03 || style.visibility === 'hidden') continue;
      const text = [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.data.trim())
        .join(' ')
        .trim();
      const paints =
        text ||
        /^(svg|use|rect|img)$/.test(element.localName) ||
        style.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
        style.backgroundImage !== 'none' ||
        style.boxShadow !== 'none';
      if (!paints) continue;
      const {left, top, width, height} = element.getBoundingClientRect();
      if (!width || !height) continue;
      painted.set(element, {
        text,
        chain,
        box: [left, top, left + width, top + height],
        scrolled: parent.scrolled,
        outside: left >= innerWidth || top >= innerHeight || left + width <= 0 || top + height <= 0,
        focused: element.matches(':focus-visible'),
        styles: STYLES.map((name) => style[name]),
      });
    }
    return painted;
  }

  const nameOf = (element) =>
    element.localName +
    (element.id ? '#' + element.id : '') +
    [...element.classList]
      .filter((name) => !name.startsWith('svelte-'))
      .map((name) => '.' + name)
      .join('');
  const describe = ({chain, text}, what) =>
    `${what}: ${chain.slice(0, 4).reverse().map(nameOf).join(' ')}${text ? ` "${text.slice(0, 30)}"` : ''}`;

  let before = null;
  /** found in the last frame: let go if an animation starts with this one (it was seen just before it) */
  let suspects = [];
  function compare() {
    frame++;
    watcher.frames++;
    // an endless hum (the thinking dots) moves what it is on, but does not bring it in or take it away
    for (const {effect, playState} of document.getAnimations())
      if (effect.getComputedTiming().iterations === Infinity) humming.add(effect.target);
      else if (playState === 'running') note(effect.target);
    // a screen change (View Transition) animates pictures of the whole page
    if (document.documentElement.dataset.nav) {
      before = null;
      suspects = [];
      return;
    }
    const now = look();
    for (const {chain, message} of suspects)
      // what started since that frame is noted under its number: all of it may be over by now
      if (!isAnimated(chain, frame - 1)) watcher.found.add(`[${watcher.during}] ${message}`);
    suspects = [];
    if (before) {
      // of something and what is in it, only the outermost is worth a line
      const named = new Set();
      const isPart = ({chain}) => chain.slice(1).some((element) => named.has(element)) || !named.add(chain[0]);
      const suspect = (item, what) => {
        if (isAnimated(item.chain, frame - GRACE_FRAMES) || isPart(item)) return;
        suspects.push({chain: item.chain, message: describe(item, what)});
      };
      for (const [element, item] of now) {
        const last = before.get(element);
        if (item.outside && (!last || last.outside)) continue;
        if (!last) {
          suspect(item, 'appears');
          continue;
        }
        if (last.text !== item.text) suspect(item, `changes from "${last.text.slice(0, 30)}"`);
        if (item.chain.some((one) => humming.has(one))) continue;
        const changed = STYLES.filter(
          // the keyboard's focus ring comes and goes at once
          (name, i) =>
            last.styles[i] !== item.styles[i] && !(name === 'outlineColor' && (last.focused || item.focused)),
        );
        if (changed.length) suspect(item, `changes ${changed}`);
        const jump = Math.max(...item.box.map((edge, i) => Math.abs(edge - last.box[i])));
        if (!jumpsAllowed && jump > JUMP_PX && last.scrolled === item.scrolled)
          suspect(item, `jumps ${Math.round(jump)}px`);
      }
      for (const [element, last] of before) {
        if (now.has(element) || last.outside) continue;
        if (element.isConnected) suspect(last, 'disappears');
        else if (
          !last.chain.some((one) => leaving.has(one) || (one.isConnected && isAnimated([one], frame - GRACE_FRAMES))) &&
          !isPart(last)
        )
          watcher.found.add(`[${watcher.during}] ${describe(last, 'is removed')}`);
      }
    }
    before = now;
  }
  // just after each frame is painted, when the page's own observers and callbacks have run
  const painted = new MessageChannel();
  painted.port1.onmessage = () => {
    compare();
    requestAnimationFrame(next);
  };
  const next = () => painted.port2.postMessage(null);
  requestAnimationFrame(next);
}

/** Starts watching page `p`; `during(what)` names what happens next, `found()` returns what changed with no animation. */
export async function watchMotion(p) {
  await p.evaluate(watch);
  return {
    during: (what) => p.evaluate((what) => (globalThis.motionWatch.during = what), what),
    found: () => p.evaluate(() => [...globalThis.motionWatch.found]),
    frames: () => p.evaluate(() => globalThis.motionWatch.frames),
  };
}
