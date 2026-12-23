// PLA-383: whether a page is still loading when its photo is due. Chrome's load event says the document arrived, not
// that the app drew it: an app's list screen was kept as a photo of its loading screen. These read what the page itself
// says, in what is on screen: aria-busy, a status that says it is loading, and a React Suspense boundary still waiting.
// PLA-384: a view transition too. While it runs Chrome paints the old screen as it was, so a loading screen the page had
// already removed was still in the photo. Other animations are not read: a page may move forever.
// PLA-385: and a skeleton (shadcn's data-slot), which many pages show without saying they are busy.
// A progress bar is never read as loading: a loan's «3 de 6 cuotas» is content.

/** How long a page that says it is loading is waited for. */
export const LOAD_WAIT_MS = 10_000;
const POLL_MS = 200;
/** Quiet reads in a row that end the wait: about 800 ms, so what just arrived has finished appearing. */
const QUIET_READS = 4;

/** The browser-side reader: true while the page says it is loading. */
export const LOADING_SCRIPT = `(() => { /* __planiaLoading */
  const seen = (e) => {
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return false;
    return !e.checkVisibility || e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  if (document.activeViewTransition) return true;
  if (document.getAnimations().some((a) => a.playState === 'running' && String((a.effect && a.effect.pseudoElement) || '').startsWith('::view-transition'))) return true;
  if ([...document.querySelectorAll('[aria-busy="true"], [data-slot="skeleton"]')].some(seen)) return true;
  const says = (e) => /^\\s*(cargando|preparando|loading)(?![a-záéíóúñ])/i.test(e.getAttribute('aria-label') || e.innerText || '');
  if ([...document.querySelectorAll('[role="status"]')].some((e) => says(e) && seen(e))) return true;
  const w = document.createTreeWalker(document.body || document, NodeFilter.SHOW_COMMENT);
  while (w.nextNode()) if (w.currentNode.data === '$?' || w.currentNode.data === '$~') return true;
  return false;
})()`;

/**
 * Waits while the page says it is loading; false when it still does at the limit. One loading state often gives way to
 * another (a splash, then a skeleton) and the content fades in after it (an app's cards came out blurred), so once one was
 * seen the page has to stay quiet for QUIET_READS.
 */
export async function untilLoaded(loading: () => Promise<boolean>, waitMs: number = LOAD_WAIT_MS, pollMs: number = POLL_MS): Promise<boolean> {
  const until = Date.now() + waitMs;
  // Only a plain true is loading: a read that fails (mid-navigation) is not.
  const busy = async () => (await loading().catch(() => false)) === true;
  if (!(await busy())) return true;
  let quiet = 0;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, pollMs));
    quiet = (await busy()) ? 0 : quiet + 1;
    if (quiet >= QUIET_READS) return true;
  }
  return quiet > 0;
}

// PLA-388: a chart library draws its lines after the page has loaded (recharts takes about 1.5 s), and a photo taken
// meanwhile showed half a line. The charts are read until they stop changing. One that never stops (a live clock) is
// photographed as it is at the limit: movement never fails a photo.
export const CHART_WAIT_MS = 5_000;
/** Equal reads in a row that say a chart is done: a line that starts slowly changes little between two reads. */
const STILL_READS = 3;

/** The browser-side reader: what the page's charts look like now, as a short text; '' when it has none. A chart is a
 *  visible SVG of at least 120×60, so icons cost nothing, that is not decoration (aria-hidden: the squares that blink
 *  for ever behind an app's bank cards took every photo to the limit). An animation that ends (a CSS one, not in the markup) reads as
 *  a change until it does. */
export const CHARTS_SCRIPT = `(() => { /* __planiaCharts */
  const charts = [...document.querySelectorAll('svg')].filter((e) => {
    if (e.closest('[aria-hidden="true"]')) return false;
    const r = e.getBoundingClientRect();
    return r.width >= 120 && r.height >= 60 && (!e.checkVisibility || e.checkVisibility());
  });
  if (!charts.length) return '';
  let h = 5381;
  for (const c of charts) { const s = c.outerHTML; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; }
  const moving = document.getAnimations().some((a) => {
    const t = a.effect && a.effect.target;
    return a.playState === 'running' && t && charts.some((c) => c.contains(t)) && Number.isFinite(a.effect.getComputedTiming().endTime);
  });
  return h + (moving ? ' ' + performance.now() : '');
})()`;

/** Waits until the page's charts stop changing, at most waitMs. A page with no chart is not waited for. */
export async function untilDrawn(charts: () => Promise<string>, waitMs: number = CHART_WAIT_MS, pollMs: number = POLL_MS): Promise<void> {
  const read = async () => {
    const x: unknown = await charts().catch(() => null);
    return typeof x === "string" ? x : "";
  };
  let last = await read();
  const until = Date.now() + waitMs;
  for (let same = 0; last && same < STILL_READS && Date.now() < until; ) {
    await new Promise((r) => setTimeout(r, pollMs));
    const next = await read();
    same = next === last ? same + 1 : 0;
    last = next;
  }
}
