// PLA-I125-2: when a page is ready for its photo, in one place. Nothing here reads an app's words («cargando»), knows a
// component library or counts on a pause being long enough. A page is ready when:
//   1. the document and every request it made have ended, and none starts for QUIET_MS;
//   2. its fonts are in, and every image in the photo is loaded and decoded;
//   3. nothing in the photo says aria-busy, and no view transition is painting the old screen;
//   4. with CSS animations and transitions stopped, two frames in a row are identical.
// A page that never gets there gives no photo: CameraFailure "camera_not_ready", with what it was still missing.
// This replaces the keyword rules of PLA-383, PLA-384, PLA-385 and PLA-388: a skeleton, a splash or a fade is a page with
// a request under way or two frames that differ, whatever it calls itself.
import { CLOCK, until, type Clock } from "./esperar.js";
import { CameraFailure, type Waiting } from "./tipos.js";

/** How long nothing may happen before a page counts as quiet. A library may start drawing a little after its data
 *  arrives (a recharts pie waits 400 ms), so it is longer than that. */
export const QUIET_MS = 500;
const POLL_MS = 100;

/** One look at the page: key says whether two are the same picture; png makes the file only for the one that is kept. */
export type Frame = { key: string; png(): Promise<Buffer> };
/** What the rule needs from a browser. */
export interface Eyes {
  waiting(): Promise<Waiting[]>;
  frame(): Promise<Frame>;
}

const neverReady = (waiting: Waiting[]) => {
  const what = waiting.map((w) => (w.detail ? `${w.kind} (${w.detail})` : w.kind)).join(", ");
  return new CameraFailure("camera_not_ready", `the page was never ready: ${what || "it kept changing"}`, waiting);
};

/** Waits until the page has been missing nothing for QUIET_MS. */
export async function untilQuiet(waiting: Eyes["waiting"], limitMs: number, clock: Clock = CLOCK): Promise<void> {
  let missing: Waiting[] = [];
  let since: number | null = null;
  const quiet = await until(
    async () => {
      const now = await waiting();
      if (now.length) {
        missing = now;
        since = null;
        return undefined;
      }
      since ??= clock.now();
      return clock.now() - since >= QUIET_MS || undefined;
    },
    limitMs,
    POLL_MS,
    clock,
  );
  if (!quiet) throw neverReady(missing);
}

/** The photo of a ready page: the second of two identical frames in a row, each taken after a quiet spell. */
export async function readyPhoto(eyes: Eyes, limitMs: number, clock: Clock = CLOCK): Promise<Buffer> {
  const end = clock.now() + limitMs;
  let last: Frame | null = null;
  for (;;) {
    await untilQuiet(() => eyes.waiting(), end - clock.now(), clock);
    const next = await eyes.frame();
    if (last?.key === next.key) return next.png();
    last = next;
    if (clock.now() >= end) throw neverReady([{ kind: "moving" }]);
  }
}

/** The browser-side reader: what the page is still missing in what the photo will show (the window, or the page down to
 *  tall CSS pixels). An image that failed to load is not waited for: the failed request is kept with the still. */
export const waitingScript = (tall: number | null): string => `(() => { /* __planiaWaiting */
  const tall = ${tall ?? "null"};
  const top = tall === null ? 0 : -scrollY, bottom = tall === null ? innerHeight : tall - scrollY;
  const seen = (e) => {
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom <= top || r.right <= 0 || r.top >= bottom || r.left >= innerWidth) return false;
    return !e.checkVisibility || e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  const out = [];
  if (document.readyState !== 'complete') out.push({ kind: 'page' });
  if (document.fonts && document.fonts.status !== 'loaded') out.push({ kind: 'fonts' });
  if (document.activeViewTransition) out.push({ kind: 'transition' });
  const decoded = (window[Symbol.for('plania.decoded')] ??= new WeakMap());
  for (const i of document.images) {
    const src = i.currentSrc || i.src;
    if (!src || !seen(i)) continue;
    if (i.complete && (!i.naturalWidth || decoded.get(i) === src)) continue;
    out.push({ kind: 'image', detail: src.startsWith('data:') ? 'data:' : src.split('?')[0].slice(0, 200) });
    if (i.complete && decoded.get(i) !== 'asked ' + src) {
      decoded.set(i, 'asked ' + src);
      const done = () => decoded.set(i, src);
      i.decode().then(done, done);
    }
  }
  for (const e of document.querySelectorAll('[aria-busy="true"]')) if (seen(e)) { out.push({ kind: 'busy', detail: e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') }); break; }
  return out.slice(0, 10);
})()`;
