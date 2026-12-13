/**
 * "Turn your phone sideways" prompt. Landscape matches the 16:9 big screen, so the 4 markers fit
 * the camera frame better. The prompt never blocks tracking: it is only shown/hidden.
 */

/** Gravity on the device's x/y axes (m/s²) needed to judge the phone's physical pose (lower = lying flat). */
const MIN_G = 4;

/**
 * Is the phone physically held sideways? Uses gravity (devicemotion accelerationIncludingGravity, device axes),
 * with hysteresis so it doesn't flicker around 45°. Returns `prev` when the phone lies flat or there is no data.
 */
export function heldSideways(gx: number | null | undefined, gy: number | null | undefined, prev: boolean): boolean {
  if (gx == null || gy == null) return prev;
  const ax = Math.abs(gx), ay = Math.abs(gy);
  if (ax + ay < MIN_G) return prev;
  return prev ? ax > ay * 0.8 : ax > ay * 1.25;
}

const portraitQuery = typeof matchMedia === 'function' ? matchMedia('(orientation: portrait)') : null;

/** Is the page laid out in portrait? (media query, else window size) */
export const isPortrait = (): boolean => portraitQuery?.matches ?? innerHeight > innerWidth;

/**
 * Show `el` while the page is portrait, hide it as soon as it is landscape. Also hides it while the phone is
 * physically held sideways, which covers Android's rotation lock (page stays portrait, camera still fits the screen).
 */
export function showLandscapeHint(el: HTMLElement): void {
  let sideways = false;
  const update = () => { el.hidden = !isPortrait() || sideways; };
  portraitQuery?.addEventListener('change', update);
  addEventListener('resize', update);
  globalThis.screen?.orientation?.addEventListener('change', update);
  addEventListener('devicemotion', (e) => {
    const g = e.accelerationIncludingGravity;
    const s = heldSideways(g?.x, g?.y, sideways);
    if (s !== sideways) { sideways = s; update(); }
  });
  update();
}

/**
 * Try to lock the page to landscape. Browsers allow this only in fullscreen or an installed web app
 * (Android Chrome); we don't force fullscreen, so on a normal tab this quietly does nothing.
 */
export function tryLockLandscape(): void {
  const o = screen.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
  try { void o?.lock?.('landscape')?.catch(() => {}); } catch { /* not supported */ }
}
