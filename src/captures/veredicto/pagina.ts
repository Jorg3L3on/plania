// PLA-I125-3: what a page says about itself, read in the browser right after its photo: its parts (name, box, texts), the
// values it shows beside a label, and what is painted over what. The verdict's mechanical checks
// (src/captures/veredicto/comprobar.ts) work on this alone, so a finding is always something that was on the page.
// The script changes nothing the app can see: it scrolls, measures and goes back to where it was.
import { FIXED_JS, UNROLL_JS } from "../camara/entera.js";

export type Box = { x: number; y: number; w: number; h: number };
/** A value beside its label: «Tu calificación» and «8/10». kind says what may be compared with what. */
export type Fact = { label: string; value: string; kind: "score" | "percent" | "money" | "number" };
export type Section = {
  n: number;
  /** A selector that finds this part again on this page. */
  sel: string;
  /** Every name the part gives itself: its label, its heading, the small line above it. The first is what it is called. */
  names: string[];
  /** It holds the page's main heading: the top of the page, not a part with a name of its own. */
  top: boolean;
  /** The parts it is inside of. */
  within: number[];
  box: Box;
  texts: string[];
  facts: Fact[];
  /** Links with a picture each (posters, products), when it is a list of them: what each is called and where it goes. */
  items: { name: string; href: string }[];
  /** What a bar fixed to the window hides of it: its name as the page opens, or its end once scrolled all the way. */
  covered: { by: "top" | "bottom"; when: "open" | "end" } | null;
  /** A text of it that something else on the page is painted over. */
  under: { text: string; by: number | null } | null;
};
/** Something looked for on the page, by a selector or by its exact words: where it is, and the part it is or is in. */
export type Mark = { box: Box; section: number | null };
export type PageRead = { url: string; width: number; height: number; text: string; sections: Section[]; marks: Record<string, Mark> };

/** find: the selectors and the words to look for, each the key of its mark. */
export const pageReadScript = (find: { selectors: string[]; words: string[] } = { selectors: [], words: [] }): string => `(() => { /* __planiaRead */
  ${FIXED_JS}
  ${UNROLL_JS}
  // The page as its photo shows it: what scrolls inside a box of its own is opened (PLA-I125-6).
  const back = unroll();
  const MAX = 60;
  const clean = (s) => (s || '').replace(/\\s+/g, ' ').trim();
  const shown = (e) => {
    if (!e.getClientRects().length) return false;
    const r = e.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    return !e.checkVisibility || e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  // The words of an element as its own text nodes give them, apart, so «8» and «/10» in two spans read «8 /10».
  const words = (e, read) => {
    const out = [];
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      const p = t.parentElement;
      if (!p || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(p.tagName) || !shown(p) || (read && p.closest('[aria-hidden=true]'))) continue;
      const s = clean(t.data);
      if (s) out.push(s);
    }
    return clean(out.join(' ')).replace(/ ?\\/ ?(?=\\d)/g, '/');
  };
  const barOf = (e) => { for (let p = e; p && p !== document.documentElement; p = p.parentElement) { const side = fixedSide(p); if (side) return { e: p, side }; } return null; };
  const chrome = (e) => !!e.closest('nav, body > header, body > footer, [role=navigation], [role=dialog], [aria-live]') || !!barOf(e);
  const item = (e) => e.closest('li, tr, [role=listitem], [role=option], [role=row]');

  // 1. The parts: what the page marks as one, and for a heading outside any of them, the largest box that has no other.
  const HEADS = 'h1, h2, h3, h4';
  const marked = [...document.querySelectorAll('section, article, aside, form, fieldset, [role=region], [role=group][aria-label], [role=group][aria-labelledby]')].filter((e) => {
    if (!shown(e) || chrome(e) || item(e)) return false;
    // One of several like it, side by side, is an item of a list, not a part of the page.
    return e.tagName !== 'ARTICLE' || ![...(e.parentElement ? e.parentElement.children : [])].some((o) => o !== e && o.tagName === 'ARTICLE');
  });
  const parts = new Set(marked);
  for (const h of document.querySelectorAll('h2, h3')) {
    if (!shown(h) || chrome(h) || item(h)) continue;
    const own = marked.find((m) => m.contains(h) && !marked.some((o) => o !== m && m.contains(o) && o.contains(h)));
    if (own && [...own.querySelectorAll(HEADS)].filter(shown)[0] === h) continue;
    let box = h;
    for (let p = h.parentElement; p && p !== document.body && p.tagName !== 'MAIN' && p !== own; p = p.parentElement) {
      if ([...p.querySelectorAll(HEADS)].some((o) => o !== h && shown(o))) break;
      box = p;
    }
    // A heading with nothing around it names nothing that can be measured.
    if (box !== h) parts.add(box);
  }
  const els = [...parts].sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1)).slice(0, MAX);
  const homeOf = (e) => { let best = -1; els.forEach((s, i) => { if (s.contains(e) && (best < 0 || els[best].contains(s))) best = i; }); return best; };

  const cssPath = (e) => {
    const steps = [];
    for (let p = e; p && p !== document.documentElement; p = p.parentElement) {
      if (p.id && document.querySelectorAll('#' + CSS.escape(p.id)).length === 1) { steps.unshift('#' + CSS.escape(p.id)); break; }
      const same = p.parentElement ? [...p.parentElement.children].filter((o) => o.tagName === p.tagName) : [p];
      steps.unshift(p.tagName.toLowerCase() + (same.length > 1 ? ':nth-of-type(' + (same.indexOf(p) + 1) + ')' : ''));
    }
    return steps.join(' > ');
  };
  const wasX = scrollX, wasY = scrollY;
  const go = (y) => scrollTo({ left: 0, top: y, behavior: 'instant' });
  go(0);
  const boxOf = (e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) }; };

  // 2. Texts: the smallest elements that hold a line of words, each in the innermost part it is in.
  const lines = [];
  for (const e of document.body.querySelectorAll('*')) {
    if (lines.length >= 1500) break;
    if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(e.tagName) || e.closest('svg')) continue;
    if (![...e.childNodes].some((c) => c.nodeType === 3 && clean(c.data)) || !shown(e)) continue;
    lines.push({ e, text: words(e), home: homeOf(e) });
  }

  // 3. Values with their label, in either order: «Tu calificación 8/10», «4.0 · Tu calificación». Not in a list's items,
  // where the same label with another value is what a list is.
  const VALUE = '(?:[$€]\\\\s?\\\\d[\\\\d.,]*|\\\\d+(?:[.,]\\\\d+)*\\\\s?%|\\\\d+(?:[.,]\\\\d+)?/\\\\d+|\\\\d+(?:[.,]\\\\d+)*)';
  const LABEL = '([\\\\p{L}][\\\\p{L} ]{1,38}[\\\\p{L}])';
  const before = new RegExp('^' + LABEL + '\\\\s*[:·]?\\\\s*(' + VALUE + ')$', 'u');
  const after = new RegExp('^(' + VALUE + ')\\\\s*[:·]?\\\\s*' + LABEL + '$', 'u');
  const factOf = (e) => {
    if (e.querySelectorAll('*').length > 12) return null;
    const s = words(e);
    if (s.length > 60) return null;
    let m = before.exec(s);
    let label = m && m[1], value = m && m[2];
    if (!m && (m = after.exec(s))) { value = m[1]; label = m[2]; }
    if (!m) return null;
    const kind = /[$€]/.test(value) ? 'money' : /%/.test(value) ? 'percent' : /\\//.test(value) ? 'score' : 'number';
    return { label: clean(label), value: clean(value), kind };
  };
  const facts = [];
  for (const e of document.body.querySelectorAll('*')) {
    if (facts.length >= 200) break;
    if (!shown(e) || chrome(e) || item(e) || e.closest('button, svg, select')) continue;
    const f = factOf(e);
    // The innermost one that says it.
    if (f && ![...e.children].some((c) => shown(c) && factOf(c))) facts.push({ ...f, home: homeOf(e) });
  }

  // 4. What is painted over what. A point is asked for everything on it, from the front to the back; what a person would
  // not see (no colour, no words, no picture) and what lets everything through for decoration does not count.
  const still = new Set([...document.querySelectorAll('*')].filter((e) => getComputedStyle(e).pointerEvents === 'none'));
  const sheet = document.createElement('style');
  sheet.textContent = '*, *::before, *::after { pointer-events: auto !important }';
  document.head.append(sheet);
  const alpha = (c) => { const m = /rgba?\\(([^)]+)\\)/.exec(c); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean); return p.length > 3 ? parseFloat(p[3]) : 1; } const k = /\\/\\s*([\\d.]+)(%?)\\s*\\)/.exec(c); return k ? parseFloat(k[1]) / (k[2] ? 100 : 1) : c === 'transparent' ? 0 : 1; };
  const painted = (e, least) => {
    const s = getComputedStyle(e);
    if (parseFloat(s.opacity) < least) return false;
    if (/^(IMG|VIDEO|CANVAS|PICTURE|IFRAME)$/.test(e.tagName) || e.closest('svg')) return true;
    if (alpha(s.backgroundColor) >= least || s.backgroundImage.includes('url(')) return true;
    return [...e.childNodes].some((c) => c.nodeType === 3 && clean(c.data));
  };
  // How much a layer of decoration hides at the very least, 0 to 1: its picture's or its gradient's clearest spot, faded
  // as it and what holds it are. What cannot be known (a blend, a mask, a picture that cannot be read) hides nothing.
  const veils = new Map();
  const veil = (e) => {
    if (veils.has(e)) return veils.get(e);
    let fade = 1;
    for (let p = e; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.mixBlendMode !== 'normal' || (s.maskImage && s.maskImage !== 'none') || (s.clipPath && s.clipPath !== 'none')) fade = 0;
      fade *= parseFloat(s.opacity);
    }
    const s = getComputedStyle(e);
    let through = 1 - alpha(s.backgroundColor);
    for (const g of s.backgroundImage.split(/,\\s*(?=[a-z-]+-gradient\\(|url\\()/)) {
      const stops = g.includes('-gradient(') ? g.match(/rgba?\\([^)]+\\)|(?:color|oklch|oklab|lab|lch)\\([^)]+\\)|transparent/g) : null;
      if (stops) through *= 1 - Math.min(...stops.map(alpha));
    }
    if (/^(IMG|CANVAS)$/.test(e.tagName) && fade) {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 8;
        const d = c.getContext('2d');
        d.drawImage(e, 0, 0, 8, 8);
        const px = d.getImageData(0, 0, 8, 8).data;
        let least = 255;
        for (let k = 3; k < px.length; k += 4) least = Math.min(least, px[k]);
        through *= 1 - least / 255;
      } catch {
        // Another site's picture cannot be read, but a JPEG has no clear spot whoever serves it.
        if (e.complete && e.naturalWidth && /\\.jpe?g(?![a-z])/i.test(decodeURIComponent(e.currentSrc))) through = 0;
      }
    }
    const v = fade * (1 - through);
    veils.set(e, v);
    return v;
  };
  // The part of a text that shows inside the boxes that cut it (a rail that scrolls sideways, a line cut short).
  const seen = (e) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    const r = range.getBoundingClientRect();
    let b = { l: r.left, t: r.top, r: r.right, b: r.bottom };
    const full = Math.max(1, r.width * r.height);
    for (let p = e; p && p !== document.body; p = p.parentElement) {
      if (getComputedStyle(p).overflow === 'visible') continue;
      const q = p.getBoundingClientRect();
      b = { l: Math.max(b.l, q.left), t: Math.max(b.t, q.top), r: Math.min(b.r, q.right), b: Math.min(b.b, q.bottom) };
    }
    const w = b.r - b.l, h = b.b - b.t;
    return w < 4 || h < 4 || (w * h) / full < 0.5 ? null : b;
  };
  const over = (e) => {
    const b = seen(e);
    if (!b) return null;
    const hits = { top: 0, bottom: 0, other: new Map() };
    let points = 0;
    for (const fy of [0.25, 0.5, 0.75]) for (const fx of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const x = b.l + (b.r - b.l) * fx, y = b.t + (b.b - b.t) * fy;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      points += 1;
      let clear = 1, hides = null;
      for (const o of document.elementsFromPoint(x, y)) {
        if (o === e || o.contains(e) || e.contains(o)) break;
        const bar = barOf(o);
        if (bar && bar.side === 'window') continue;
        // Glass is still in the way of what is read behind it: a bar counts from a faint colour on.
        if (bar) { if (painted(o, 0.2) || getComputedStyle(o).backdropFilter !== 'none' && !!getComputedStyle(o).backdropFilter) { hits[bar.side] += 1; break; } continue; }
        // Decoration lets the pointer through: one layer is a tint, several one over the other can hide a text whole.
        if (still.has(o) && !clean(o.textContent)) { const v = veil(o); if (v) { hides ||= o; clear *= 1 - v; } if (clear > 0.3) continue; hits.other.set(hides, (hits.other.get(hides) || 0) + 1); break; }
        if (painted(o, 0.6)) { hits.other.set(o, (hits.other.get(o) || 0) + 1); break; }
      }
    }
    return { points, ...hits };
  };
  const half = (n, r) => r && r.points >= 8 && n >= r.points / 2;
  const headOf = (s) => {
    const by = clean(s.getAttribute('aria-labelledby')).split(' ').map((id) => id && document.getElementById(id)).find((h) => h && s.contains(h) && shown(h));
    return by || [...s.querySelectorAll(HEADS)].find(shown) || null;
  };
  const covered = els.map(() => null);
  const under = els.map(() => null);
  try {
    const mark = (when) => els.forEach((s, i) => {
      if (covered[i]) return;
      const mine = lines.filter((l) => l.home === i);
      const what = when === 'open' ? headOf(s) : mine.length ? mine[mine.length - 1].e : null;
      const r = what && over(what);
      for (const side of ['top', 'bottom']) if (r && half(r[side], r)) covered[i] = { by: side, when };
    });
    mark('open');
    go(document.documentElement.scrollHeight);
    if (scrollY > 0) mark('end');
    for (const l of lines) {
      if (l.home < 0 || under[l.home] || l.text.length < 2 || chrome(l.e)) continue;
      const r = l.e.getBoundingClientRect();
      if (r.top < innerHeight * 0.2 || r.bottom > innerHeight * 0.8) go(Math.max(0, r.top + scrollY - innerHeight / 2));
      const o = over(l.e);
      if (!o) continue;
      const n = [...o.other.values()].reduce((a, b) => a + b, 0);
      if (half(n, o)) { const by = homeOf([...o.other.keys()][0]); under[l.home] = { text: l.text.slice(0, 80), by: by < 0 || by === l.home ? null : by }; }
    }
  } finally {
    sheet.remove();
    go(0);
  }

  // 5. What each part calls itself. A small line above its heading is a name too, and the better one when the heading
  // only repeats the page's own.
  const main = [...document.querySelectorAll('h1')].find(shown);
  const title = main ? words(main) : '';
  const sections = els.map((s, i) => {
    const h = headOf(s);
    const first = lines.find((l) => s.contains(l.e));
    const above = first && h && first.e !== h && !h.contains(first.e) && first.text.length <= 40 && (first.e.compareDocumentPosition(h) & 4) ? first.text : null;
    const names = [];
    for (const n of [h && words(h) !== title ? words(h) : null, above, clean(s.getAttribute('aria-label')), h ? words(h) : null]) if (n && n.length <= 80 && !names.includes(n)) names.push(n);
    const mine = lines.filter((l) => l.home === i);
    return {
      n: i, sel: cssPath(s), names, top: !!main && s.contains(main), within: els.flatMap((o, k) => (o !== s && o.contains(s) ? [k] : [])), box: boxOf(s),
      texts: [...new Set(mine.filter((l) => !l.e.closest('button')).map((l) => l.text))].slice(0, 80).map((t) => t.slice(0, 400)),
      facts: facts.filter((f) => f.home === i).map(({ home, ...f }) => f).slice(0, 30),
      items: [...s.querySelectorAll('a[href]')].filter((a) => shown(a) && (a.querySelector('img, picture, svg') || (item(a) && item(a).querySelector('img, picture')))).slice(0, 60).map((a) => {
        // The first that is more than a letter: a drawn poster shows the film's initial, and its name is beside it.
        const li = item(a), pic = a.querySelector('img[alt]') || (li && li.querySelector('img[alt]'));
        const h = a.querySelector('h2, h3, h4, h5, h6, strong, b');
        const names = [h && words(h, true), words(a, true), clean(a.getAttribute('aria-label')), clean(pic && pic.getAttribute('alt')), li && words(li, true)];
        return { name: (names.find((n) => n && n.length > 1) || '').slice(0, 80), href: a.origin + a.pathname + a.search };
      }),
      covered: covered[i], under: under[i],
    };
  });
  // 6. What it was asked to look for.
  const marks = {};
  const flat = (t) => t.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/[^\\p{L}\\p{N}$%/]+/gu, ' ').trim();
  const mark = (key, e) => { const home = homeOf(e); marks[key] = { box: boxOf(e), section: home < 0 ? null : home }; };
  for (const sel of ${JSON.stringify(find.selectors)}) { let e = null; try { e = [...document.querySelectorAll(sel)].find(shown); } catch {} if (e) mark(sel, e); }
  for (const w of ${JSON.stringify(find.words)}) { const l = lines.find((x) => flat(x.text) === flat(w)); if (l) mark(w, l.e); }
  const out = { marks, url: location.pathname, width: innerWidth, height: Math.ceil(document.documentElement.scrollHeight), text: lines.map((l) => l.text).join('\\n').slice(0, 60000), sections };
  scrollTo({ left: wasX, top: wasY, behavior: 'instant' });
  back();
  return out;
})()`;
