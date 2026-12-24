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

/** The tallest photo, in CSS pixels (PLA-I82-4). */
export const MAX_TALL = 8000;

// Shared by the photo and by what frames a part of it (partScript, src/captures/run.ts): which side of the window a fixed
// element belongs to. One inside a transformed parent moves with the page and is not fixed at all.
export const FIXED_JS = `
  const fixedSide = (e) => {
    if (getComputedStyle(e).position !== 'fixed') return null;
    for (let p = e.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.transform !== 'none' || s.perspective !== 'none' || s.filter !== 'none' || (s.backdropFilter && s.backdropFilter !== 'none') || /paint|layout|strict|content/.test(s.contain) || /transform|perspective|filter/.test(s.willChange)) return null;
    }
    const r = e.getBoundingClientRect();
    if (r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9) return 'window';
    return r.top > innerHeight - r.bottom ? 'bottom' : 'top';
  };`;

/** Scrolls through the page once, so what loads or appears when it comes into view does so before the photo. */
export const WALK_SCRIPT = `(async () => { /* __planiaWalk */
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  for (const i of document.querySelectorAll('img[loading="lazy"], iframe[loading="lazy"]')) i.loading = 'eager';
  for (let y = 0; y < Math.min(document.documentElement.scrollHeight, ${MAX_TALL}); y += innerHeight) {
    scrollTo({ top: y, behavior: 'instant' });
    await frame();
  }
  scrollTo({ top: 0, behavior: 'instant' });
  await frame();
})()`;

// Holds the page still for the pieces: answers the page's height, and leaves piece(y, first, last) and release() behind.
const HOLD_SCRIPT = `(() => { /* __planiaHold */
  ${FIXED_JS}
  const undo = [];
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
      scrollTo({ top: y, behavior: 'instant' });
      await frame();
      return scrollY;
    },
    release() {
      for (const f of [...shown.reverse(), ...undo.reverse()]) f();
      scrollTo({ top: 0, behavior: 'instant' });
    },
  };
  return Math.min(Math.ceil(document.documentElement.scrollHeight), ${MAX_TALL});
})()`;

const hold = (call: string) => `window[Symbol.for('plania.hold')].${call}`;

/** One whole-page frame. shot photographs the window as it is now. */
export async function wholePage(page: { evaluate<T>(js: string): Promise<T>; shot(): Promise<Buffer> }, v: Viewport): Promise<Frame> {
  const tall = await page.evaluate<number>(HOLD_SCRIPT);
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
