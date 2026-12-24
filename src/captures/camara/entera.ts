// PLA-I125-2: a whole-page photo made of windows. The old camera asked Chrome for the page beyond the window in one go: a
// bar fixed to the foot of the window came out in the middle of the page, over the content, and a picture that loads on
// scroll was never there. Here the page is photographed one window at a time, as a person scrolls it, and the pieces are
// put together. The window never changes size, so nothing sized to it can stretch:
//   - a sticky part stays at its own place in the page, once;
//   - a fixed bar shows once: on the first window when it hangs from the top, at the foot of the photo when it sits at
//     the bottom;
//   - a fixed layer as big as the window (a glow, a tint) shows on the first window; below it only its solid colour goes
//     on, so text written over it can be read. One that is a picture goes on whole.
import { createHash } from "node:crypto";
import sharp from "sharp";
import type { Viewport } from "./tipos.js";
import type { Frame } from "./lista.js";

/** The tallest photo, in CSS pixels (PLA-I82-4). PLA-I125-6: a page that goes on says so in its proof, and one whose
 *  part is further down is photographed down to it, up to REACH_TALL. */
export const MAX_TALL = 8000;
export const REACH_TALL = 20_000;
const PART_ROOM = 120;
export const tallFor = (downTo = 0): number => (downTo > MAX_TALL ? Math.min(REACH_TALL, Math.ceil(downTo + PART_ROOM)) : MAX_TALL);

// PLA-I125-6: an app whose window never scrolls, because one box inside it does (a bar on top, a list that moves under
// it). A photo of the page was only its first screen. unroll() opens that box to its whole height, with whatever holds
// it, and returns how to put everything back. A dialog's own list is not the page: it stays as it is.
export const UNROLL_JS = `
  const unroll = () => {
    const root = document.documentElement;
    if (root.scrollHeight > innerHeight + 1) return () => {};
    let box = null, most = innerWidth * innerHeight * 0.4;
    for (const e of document.body ? document.body.querySelectorAll('*') : []) {
      if (e.scrollHeight <= e.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(e).overflowY) || e.closest('dialog, [role=dialog], [aria-modal=true], textarea')) continue;
      const r = e.getBoundingClientRect();
      const area = r.width * r.height;
      if (area >= most) { box = e; most = area; }
    }
    if (!box) return () => {};
    const at = box.scrollTop, undo = [];
    for (let e = box; e; e = e.parentElement) {
      const s = getComputedStyle(e), r = e.getBoundingClientRect(), was = e.getAttribute('style');
      const up = e.parentElement && getComputedStyle(e.parentElement);
      const set = { height: 'auto', 'max-height': 'none', 'min-height': Math.floor(r.height) + 'px', 'overflow-y': 'visible', 'overflow-x': e === box || s.overflowX === 'hidden' ? 'clip' : 'visible', transition: 'none' };
      // A box that no longer scrolls would push its neighbours aside to fit its content.
      if (s.minWidth === 'auto') set['min-width'] = '0';
      if (up && /flex/.test(up.display) && up.flexDirection.startsWith('column')) set.flex = 'none';
      if (s.position === 'fixed' || s.position === 'absolute') Object.assign(set, { position: 'relative', inset: 'auto', width: r.width + 'px' });
      undo.push(() => (was === null ? e.removeAttribute('style') : e.setAttribute('style', was)));
      for (const [k, v] of Object.entries(set)) e.style.setProperty(k, v, 'important');
    }
    const back = () => { for (const f of undo) f(); box.scrollTop = at; };
    if (root.scrollHeight > innerHeight + 1) return back;
    back();
    return () => {};
  };`;

// Shared by the photo and by what frames a part of it (partScript, src/captures/run.ts): which side of the window a fixed
// element belongs to. One inside a transformed parent moves with the page and is not fixed at all.
export const FIXED_JS = `
  const holds = (p) => {
    const s = getComputedStyle(p);
    return s.transform !== 'none' || s.perspective !== 'none' || s.filter !== 'none' || (s.backdropFilter && s.backdropFilter !== 'none') || /paint|layout|strict|content/.test(s.contain) || /transform|perspective|filter/.test(s.willChange);
  };
  const fixedSide = (e) => {
    if (getComputedStyle(e).position !== 'fixed') return null;
    for (let p = e.parentElement; p; p = p.parentElement) if (holds(p)) return null;
    const r = e.getBoundingClientRect();
    if (r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9) return 'window';
    return r.top > innerHeight - r.bottom ? 'bottom' : 'top';
  };`;

/** Scrolls through the page once, so what loads or appears when it comes into view does so before the photo. */
export const walkScript = (max: number): string => `(async () => { /* __planiaWalk */
  ${UNROLL_JS}
  const back = unroll();
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  for (const i of document.querySelectorAll('img[loading="lazy"], iframe[loading="lazy"]')) i.loading = 'eager';
  for (let y = 0; y < Math.min(document.documentElement.scrollHeight, ${max}); y += innerHeight) {
    scrollTo({ top: y, behavior: 'instant' });
    await frame();
  }
  scrollTo({ top: 0, behavior: 'instant' });
  back();
  await frame();
})()`;

// Holds the page still for the pieces: answers how tall the photo is, how tall the page is and its fixed bars, and leaves piece(y, first, last) and release() behind.
const holdScript = (max: number): string => `(() => { /* __planiaHold */
  ${FIXED_JS}
  ${UNROLL_JS}
  const undo = [unroll()];
  const set = (e, props) => {
    const was = e.getAttribute('style');
    for (const [k, v] of Object.entries(props)) e.style.setProperty(k, v, 'important');
    return () => (was === null ? e.removeAttribute('style') : e.setAttribute('style', was));
  };
  const all = [];
  const collect = (root) => { for (const e of root.querySelectorAll('*')) { all.push(e); if (e.shadowRoot) collect(e.shadowRoot); } };
  collect(document);
  scrollTo({ top: 0, behavior: 'instant' });
  const fixed = [];
  for (const e of all) {
    const s = getComputedStyle(e);
    if (s.position === 'sticky') undo.push(set(e, { position: 'relative', inset: 'auto', transition: 'none' }));
    else if (s.position === 'fixed' && !fixed.some((f) => f.e.contains(e))) {
      const side = fixedSide(e);
      if (side) fixed.push({ e, side });
    }
    // A gradient fixed to the window would start again on every piece: it is drawn once, on the first window.
    if (s.backgroundAttachment.includes('fixed') && s.backgroundImage !== 'none' && !s.backgroundImage.includes('url('))
      undo.push(set(e, { 'background-attachment': 'scroll', 'background-repeat': 'no-repeat', ...(/auto|cover|contain|%/.test(s.backgroundSize) ? { 'background-size': innerWidth + 'px ' + innerHeight + 'px' } : {}) }));
  }
  // PLA-398: a strip drawn by ::before or ::after is no element: it was painted again at the top of every piece, over
  // the text there. Its place is read from its own edges, and it is hidden by a rule, the only way to reach it.
  const drawn = [];
  for (const e of all) {
    if (fixed.some((f) => f.e.contains(e))) continue;
    for (const at of ['before', 'after']) {
      const s = getComputedStyle(e, '::' + at);
      if (s.position !== 'fixed' || s.content === 'none' || s.content === 'normal' || s.display === 'none') continue;
      let held = false;
      for (let p = e; p && !held; p = p.parentElement) held = holds(p);
      if (held) continue;
      const [top, bottom, w, h] = [s.top, s.bottom, s.width, s.height].map(parseFloat);
      // As big as the window: a colour or a picture is the page's own ground and stays; a glow shows once.
      const whole = w >= innerWidth * 0.9 && h >= innerHeight * 0.9;
      const ground = whole && (s.backgroundImage.includes('url(') || /^rgb\\(/.test(s.backgroundColor));
      if (!ground) drawn.push({ e, at, side: !whole && top > bottom ? 'bottom' : 'top' });
    }
  }
  const roots = new Set(drawn.map((d) => d.e.getRootNode()));
  if (roots.size) {
    const rule = new CSSStyleSheet();
    rule.replaceSync('[data-plania-no-before]::before, [data-plania-no-after]::after { opacity: 0 !important; transition: none !important; animation: none !important }');
    for (const r of roots) {
      r.adoptedStyleSheets = [...r.adoptedStyleSheets, rule];
      undo.push(() => { r.adoptedStyleSheets = r.adoptedStyleSheets.filter((x) => x !== rule); });
    }
  }
  const picture = (e) => getComputedStyle(e).backgroundImage.includes('url(') || !!e.querySelector('img, video, canvas, picture');
  const solid = (e) => { const m = /rgba?\\(([^)]+)\\)/.exec(getComputedStyle(e).backgroundColor); const p = m ? m[1].split(/[ ,/]+/) : []; return p.length === 3 || Number(p[3]) === 1; };
  const kinds = new Map(fixed.map(({ e, side }) => [e, side !== 'window' ? side : !solid(e) ? 'top' : picture(e) ? 'every' : 'colour']));
  let shown = [];
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  window[Symbol.for('plania.hold')] = {
    async piece(y, first, last) {
      for (const f of shown.reverse()) f();
      shown = [];
      for (const { e } of fixed) {
        const kind = kinds.get(e);
        if (kind === 'every' || (kind === 'top' && first) || (kind === 'bottom' && last) || (kind === 'colour' && first)) continue;
        if (kind !== 'colour') { shown.push(set(e, { opacity: '0', transition: 'none' })); continue; }
        shown.push(set(e, { 'background-image': 'none' }));
        for (const c of e.children) shown.push(set(c, { opacity: '0', transition: 'none' }));
      }
      for (const { e, at, side } of drawn) {
        if (side === 'top' ? first : last) continue;
        e.setAttribute('data-plania-no-' + at, '');
        shown.push(() => e.removeAttribute('data-plania-no-' + at));
      }
      scrollTo({ top: y, behavior: 'instant' });
      await frame();
      return scrollY;
    },
    release() {
      for (const f of [...shown.reverse(), ...undo.reverse()]) f();
      scrollTo({ top: 0, behavior: 'instant' });
    },
  };
  const full = Math.ceil(document.documentElement.scrollHeight);
  return { tall: Math.min(full, ${max}), full, bars: fixed.filter((f) => f.side !== 'window').length };
})()`;

const hold = (call: string) => `window[Symbol.for('plania.hold')].${call}`;

/** What a whole page turned out to be: its real height, and the bars fixed to the window. */
export type Measured = { tall: number; full: number; bars: number };
/** One whole-page frame. shot photographs the window as it is now. */
export async function wholePage(page: { evaluate<T>(js: string): Promise<T>; shot(): Promise<Buffer> }, v: Viewport, o: { max?: number; measured?: (m: Measured) => void } = {}): Promise<Frame> {
  const m = await page.evaluate<Measured>(holdScript(o.max ?? MAX_TALL));
  o.measured?.(m);
  const { tall } = m;
  const pieces: { top: number; png: Buffer }[] = [];
  try {
    for (let y = 0; y === 0 || y < tall; y += v.height) {
      // The last piece is a whole window that ends where the page ends, over the one before it: a bar at the foot is
      // never cut by a short remainder.
      const last = y + v.height >= tall;
      const top = await page.evaluate<number>(hold(`piece(${last ? Math.max(0, tall - v.height) : y}, ${y === 0}, ${last})`));
      pieces.push({ top, png: await page.shot() });
    }
  } finally {
    await page.evaluate(hold("release()"));
  }
  const key = createHash("sha256");
  for (const p of pieces) key.update(`${p.top} `).update(p.png);
  return { key: key.digest("hex"), png: () => join(pieces, v, Math.max(tall, v.height)) };
}

async function join(pieces: { top: number; png: Buffer }[], v: Viewport, tall: number): Promise<Buffer> {
  if (pieces.length === 1) return pieces[0]!.png;
  const px = (n: number) => Math.round(n * v.scale);
  return sharp({ create: { width: px(v.width), height: px(tall), channels: 3, background: "#ffffff" } })
    .composite(pieces.map((p) => ({ input: p.png, left: 0, top: px(p.top) })))
    .png()
    .toBuffer();
}
