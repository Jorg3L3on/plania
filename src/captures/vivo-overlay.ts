// PLA-I125-5: the script the live proxy adds to a page inside Plania's frame. It scrolls to a part and outlines it, and,
// while the owner is pointing, says which element was touched. It is the only thing Plania puts in the app's page:
//   - it speaks only to the page that frames it, only at the origins the proxy was told, and hears only that page;
//   - it does nothing in a tab of its own, or in a frame inside the app;
//   - it takes its own tag out and draws in a closed shadow root, so the app's page and its framework never see it;
//   - it never reads what was typed: a field is known by its label.
// Messages are {plania: 1, type, ...}; the other side is ui/src/lib/sala.ts. Plain JavaScript,
// only ASCII, since it goes into pages of any charset.

const SOURCE = `(function () {
  var tag = document.currentScript;
  if (tag) tag.remove();
  var parent = window.parent;
  if (parent === window || parent !== window.top) return;
  var allowed = __ORIGINS__;
  var above = location.ancestorOrigins && location.ancestorOrigins[0];
  if (above) allowed = allowed.filter(function (o) { return o === above; });
  if (!allowed.length) return;

  var route = function () { return location.pathname + location.search + location.hash; };
  var say = function (type, more) {
    var m = Object.assign({}, more, { plania: 1, type: type, route: route() });
    allowed.forEach(function (o) { parent.postMessage(m, o); });
  };
  var clean = function (s, max) { return String(s || '').split(/[ \\t\\r\\n\\u00a0]+/).join(' ').trim().slice(0, max); };

  // ---- What is drawn: one layer over the page, with the outline of a part and of the element under the pointer.
  var host = null, layer = null, frames = {}, pointing = false;
  var draw = function () {
    if (host && host.isConnected) return;
    host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    var put = function (el, css) { Object.keys(css).forEach(function (k) { el.style.setProperty(k, css[k], 'important'); }); };
    put(host, { all: 'initial', position: 'fixed', inset: '0', 'z-index': '2147483647', 'pointer-events': 'none' });
    var root = host.attachShadow({ mode: 'closed' });
    layer = document.createElement('div');
    put(layer, { position: 'absolute', inset: '0', 'pointer-events': pointing ? 'auto' : 'none', cursor: 'crosshair' });
    root.append(layer);
    [['part', '#6ee7a0'], ['hover', '#ffb454'], ['picked', '#ffb454']].forEach(function (x) {
      var d = document.createElement('div');
      put(d, { position: 'absolute', display: 'none', 'box-sizing': 'border-box', 'border-radius': '8px', 'pointer-events': 'none', border: '3px ' + (x[0] === 'hover' ? 'dashed ' : 'solid ') + x[1] });
      root.append(d);
      frames[x[0]] = { box: d, el: null };
    });
    document.documentElement.append(host);
  };
  var following = false;
  var follow = function () {
    var some = false;
    Object.keys(frames).forEach(function (k) {
      var f = frames[k], r = f.el && f.el.isConnected ? f.el.getBoundingClientRect() : null;
      if (!r || !r.width || !r.height) { f.box.style.setProperty('display', 'none', 'important'); some = some || !!f.el; return; }
      some = true;
      f.box.style.setProperty('display', 'block', 'important');
      f.box.style.left = r.left - 4 + 'px'; f.box.style.top = r.top - 4 + 'px';
      f.box.style.width = r.width + 8 + 'px'; f.box.style.height = r.height + 8 + 'px';
    });
    following = some;
    if (some) requestAnimationFrame(follow);
  };
  var outline = function (which, el) {
    draw();
    frames[which].el = el;
    if (!following) { following = true; requestAnimationFrame(follow); }
  };

  // ---- A part of the page
  var find = function (selector, byId) {
    try {
      if (!byId) return document.querySelector(selector);
      var id = decodeURIComponent(selector.slice(1));
      return document.getElementById(id) || document.getElementsByName(id)[0] || null;
    } catch (e) { return null; }
  };
  // By hand: scrollIntoView also moves the page around this one.
  var reach = function (el) {
    var bring = function (box, top, height) {
      var r = el.getBoundingClientRect();
      var by = r.top - top - (r.height < height * 0.8 ? (height - r.height) / 2 : 96);
      box.scrollBy({ top: by, left: 0, behavior: 'instant' });
    };
    for (var b = el.parentElement; b && b !== document.body && b !== document.documentElement; b = b.parentElement)
      if (b.scrollHeight > b.clientHeight && /auto|scroll/.test(getComputedStyle(b).overflowY)) bring(b, b.getBoundingClientRect().top, b.clientHeight);
    bring(window, 0, innerHeight);
  };
  var looking = 0, partOn = null;
  var part = function (m) {
    var mine = ++looking, until = Date.now() + 8000;
    var look = function () {
      if (mine !== looking) return;
      var el = find(String(m.selector), !!m.byId);
      if (!el && Date.now() < until) return void setTimeout(look, 200);
      if (el) {
        reach(el);
        partOn = location.pathname;
        outline('part', el);
      }
      say('part', { id: m.id, ok: !!el });
    };
    look();
  };

  // ---- An element, by what it is
  var one = function (s, el) { try { var all = document.querySelectorAll(s); return all.length === 1 && all[0] === el; } catch (e) { return false; } };
  var selectorOf = function (el) {
    var path = [];
    for (var e = el; e && e !== document.documentElement; e = e.parentElement) {
      var tagName = CSS.escape(e.localName), named = null;
      // An id a framework made up is another one on the next load.
      if (e.id && !/^(:|_r_|radix-|headlessui-|react-)|[0-9]{4,}/.test(e.id)) named = '#' + CSS.escape(e.id);
      ['data-testid', 'data-test', 'data-control', 'name'].forEach(function (a) {
        var v = e.getAttribute(a);
        if (!named && v) named = tagName + '[' + a + '=' + JSON.stringify(v) + ']';
      });
      if (named && one([named].concat(path).join(' > '), el)) return [named].concat(path).join(' > ');
      var same = e.parentElement ? Array.prototype.filter.call(e.parentElement.children, function (x) { return x.localName === e.localName; }) : [e];
      path.unshift(same.length > 1 ? tagName + ':nth-of-type(' + (same.indexOf(e) + 1) + ')' : tagName);
    }
    return 'html > ' + path.join(' > ');
  };
  var KINDS = [['button', 'button,[role=button],input[type=submit],input[type=button]'], ['link', 'a[href]'], ['field', 'input,textarea,select,[contenteditable=true]'], ['image', 'img,picture,svg,canvas,video'], ['title', 'h1,h2,h3,h4,h5,h6'], ['text', 'p,span,small,strong,em,li,label,dt,dd,td,th']];
  var kindOf = function (el) { var k = KINDS.find(function (x) { return el.matches(x[1]); }); return k ? k[0] : 'part'; };
  var textOf = function (el) {
    var label = el.labels && el.labels[0] ? el.labels[0].innerText : '';
    if (el.matches('input[type=submit],input[type=button]')) label = el.value;
    var own = el.matches('input,textarea,select') || el.isContentEditable ? '' : el.innerText || el.textContent;
    return clean(own || label || el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('placeholder') || el.getAttribute('title'), 200);
  };
  var under = function (x, y) {
    layer.style.setProperty('pointer-events', 'none', 'important');
    var el = document.elementFromPoint(x, y);
    layer.style.setProperty('pointer-events', 'auto', 'important');
    if (!el || el === host) return null;
    // A drawing or a word inside a button is that button.
    return el.closest('button,a[href],[role=button],input,select,textarea') || el.closest('svg') || el;
  };

  // ---- Pointing: the layer takes every touch, and the app hears none of them.
  var at = null;
  var over = function (e) { at = [e.clientX, e.clientY]; var el = under(at[0], at[1]); outline('hover', el); };
  var pick = function (e) {
    var el = under(e.clientX, e.clientY);
    if (!el) return;
    outline('picked', el);
    var r = el.getBoundingClientRect(), d = document.documentElement;
    say('picked', {
      selector: selectorOf(el).slice(0, 500), text: textOf(el), kind: kindOf(el),
      box: { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height },
      seen: { x: r.left, y: r.top, w: r.width, h: r.height },
      page: { w: Math.max(d.scrollWidth, innerWidth), h: Math.max(d.scrollHeight, innerHeight) },
      viewport: { w: innerWidth, h: innerHeight }
    });
  };
  var wheel = function (e) {
    for (var el = under(e.clientX, e.clientY); el && el !== document.documentElement; el = el.parentElement) {
      var s = getComputedStyle(el);
      if ((/auto|scroll/.test(s.overflowY) && el.scrollHeight > el.clientHeight && e.deltaY) || (/auto|scroll/.test(s.overflowX) && el.scrollWidth > el.clientWidth && e.deltaX)) {
        el.scrollBy(e.deltaX, e.deltaY);
        e.preventDefault();
        return;
      }
    }
  };
  ['pointerdown', 'pointerup', 'pointermove', 'pointerover', 'pointerout', 'mousedown', 'mouseup', 'mousemove', 'mouseover', 'mouseout', 'click', 'dblclick', 'auxclick', 'contextmenu', 'touchstart', 'touchmove', 'touchend', 'wheel', 'keydown'].forEach(function (type) {
    window.addEventListener(type, function (e) {
      if (type === 'pointerdown' || type === 'keydown' || type === 'wheel') used();
      if (!pointing) return;
      if (type === 'keydown') {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopImmediatePropagation();
        return say('escape');
      }
      e.stopImmediatePropagation();
      if (type === 'wheel') return wheel(e);
      if (type.slice(0, 5) !== 'touch' && type.slice(0, 7) !== 'pointer') e.preventDefault();
      if (type === 'pointermove' && e.pointerType !== 'touch') over(e);
      if (type === 'click') pick(e);
    }, { capture: true, passive: type.slice(0, 5) === 'touch' });
  });
  var point = function (on) {
    pointing = on;
    draw();
    layer.style.setProperty('pointer-events', on ? 'auto' : 'none', 'important');
    if (!on) { outline('hover', null); outline('picked', null); }
  };

  // PLA-397: the frame lets no tab open, and the app does not know: Plania's page says it, or the link looks broken.
  window.addEventListener('click', function (e) {
    var a = !pointing && !e.defaultPrevented && e.target && e.target.closest && e.target.closest('a[href]');
    if (a && a.target && a.target !== '_self') say('tab');
  });

  // ---- Told by Plania's page
  window.addEventListener('message', function (e) {
    var m = e.data;
    if (e.source !== parent || allowed.indexOf(e.origin) < 0 || !m || m.plania !== 1) return;
    e.stopImmediatePropagation();
    if (m.type === 'part') part(m);
    else if (m.type === 'point') point(!!m.on);
    else if (m.type === 'drop') outline('picked', null);
    else if (m.type === 'go' && typeof m.path === 'string' && m.path[0] === '/') {
      var to = new URL(m.path, location.origin);
      if (to.origin === location.origin) location.replace(to.href);
    } else if (m.type === 'follow') {
      var a = find(String(m.selector), false);
      if (a && a.href && new URL(a.href).origin === location.origin) location.replace(a.href);
      else say('part', { id: m.id, ok: false });
    }
  }, true);

  // ---- Said to Plania's page
  var lastUse = 0;
  var used = function () { if (Date.now() - lastUse > 60000) { lastUse = Date.now(); say('used'); } };
  var ready = function () {
    say('ready');
    var was = route();
    setInterval(function () {
      if (route() === was) return;
      was = route();
      // PLA-397: an app that changes page without loading may keep the very element (its <main>): the outline was of the other page.
      if (partOn !== null && partOn !== location.pathname) { partOn = null; outline('part', null); }
      say('route');
    }, 400);
    // An app that hides itself when it sees it is framed.
    setTimeout(function () {
      var s = document.body && getComputedStyle(document.body);
      if (s && (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0')) say('hidden');
    }, 3000);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();`;

/** The script, told which pages may frame the copy. */
export const overlayScript = (origins: string[]): string => SOURCE.replace("__ORIGINS__", () => JSON.stringify(origins).replace(/</g, "\\u003c"));
