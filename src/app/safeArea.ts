/* iOS paints a Home Screen app's first few frames with safe-area insets of 0, so the home screen's sign jumped down out
   of the launch image's. Each launch starts from the insets the last one measured (app.css --safe-top, --safe-bottom). */
import {isHomeScreenApp} from '../lib/platform.ts';
import {loadSaved, save, STORAGE_KEYS} from '../lib/storage.ts';

/** the real insets are in place well before this */
const SETTLED_MS = 2000;

/** Call before the first render. */
export function startWithLastSafeArea() {
  if (!isHomeScreenApp()) return;
  const last = loadSaved<{top: string; bottom: string}>(STORAGE_KEYS.safeArea);
  const {style} = document.documentElement;
  if (last) {
    style.setProperty('--last-safe-top', last.top);
    style.setProperty('--last-safe-bottom', last.bottom);
  }
  setTimeout(() => {
    const probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)';
    document.body.append(probe);
    const {paddingTop: top, paddingBottom: bottom} = getComputedStyle(probe);
    probe.remove();
    save(STORAGE_KEYS.safeArea, {top, bottom});
    // from here on the live insets rule alone
    style.removeProperty('--last-safe-top');
    style.removeProperty('--last-safe-bottom');
  }, SETTLED_MS);
}
