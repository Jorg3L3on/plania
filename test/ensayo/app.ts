// PLA-I125-2: the rehearsal app: a tiny server with no dependencies whose pages fail a careless camera in the ways real
// apps did. Everything on it is made up. Each page is used by one case of test/ensayo/casos.ts, which says what a
// correct photo of it is. Parts are flat colours, so a case can read a photo by its pixels.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import zlib from "node:zlib";
import sharp from "sharp";
import { fichaDePelicula } from "./ficha.js";

export const ROJO = "#d02020";
export const VERDE = "#20a040";
export const AZUL = "#2040d0";
export const AMARILLO = "#e0c020";
export const MORADO = "#8020a0";
export const GRIS = "#c8c8c8";
export const CANVAS = "#101418";
export const LOGIN = "/entrar";
/** The rehearsal's test accounts, each with the colour its private page is painted. */
export const CUENTAS: Record<string, string> = { "ana@example.com": VERDE, "beto@example.com": MORADO };

export type Ensayo = {
  url: string;
  /** Adds one made-up row; false when its id is taken, as a unique column answers. */
  sembrar(id: string, color: string): boolean;
  /** Sets the password of a test account. */
  clave(user: string, password: string): void;
  close(): Promise<void>;
};

const page = (body: string, head = "") =>
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Ensayo</title><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font:16px sans-serif;background:#fff}.b{height:200px}</style>${head}</head><body>${body}</body></html>`;
const block = (color: string, h: number, more = "") => `<div style="height:${h}px;background:${color}" ${more}></div>`;

// Slow page: a skeleton that never says it is loading, then data, then a picture that takes its own time, faded in.
const LENTA = page(
  `<main id="m">${block(GRIS, 300)}</main><script>
  fetch('/datos/lentos').then((r) => r.json()).then((d) => {
    const m = document.getElementById('m');
    m.innerHTML = '<div style="height:300px;background:' + d.color + '"></div><img src="/imagen/lenta.png" style="display:block;width:300px;height:200px;animation:entra 700ms ease-out">';
  });</script>`,
  `<style>@keyframes entra{from{opacity:0}}</style>`,
);
// Pages that never get ready: a part that says it is busy for ever, a request nobody answers, a block that never stops.
const OCUPADA = page(`<section aria-busy="true" style="height:200px">…</section>`);
const COLGADA = page(`<h1>Lista</h1><script>fetch('/datos/nunca')</script>`);
const INQUIETA = page(`<div id="x" style="position:relative;width:80px;height:80px;background:${ROJO}"></div><script>let n = 0; const x = document.getElementById('x'); (function f() { x.style.left = (n = (n + 7) % 900) + 'px'; requestAnimationFrame(f); })();</script>`);

// A chart a library draws by hand once its data is in, after a short wait, beside decoration that moves for ever.
const GRAFICA = page(
  `<svg id="g" width="600" height="300" style="display:block;background:#fff"></svg><i style="display:block;width:20px;height:20px;background:${GRIS};animation:late 1s infinite alternate"></i><script>
  fetch('/datos/rapidos').then((r) => r.json()).then(() => setTimeout(() => {
    const t0 = performance.now();
    (function f(t) {
      const k = Math.min(1, Math.max(0, (t - t0) / 1500));
      document.getElementById('g').innerHTML = '<rect x="0" y="140" width="' + 600 * k + '" height="20" fill="${AZUL}"/>';
      if (k < 1) requestAnimationFrame(f);
    })(t0);
  }, 400));</script>`,
  `<style>@keyframes late{to{opacity:.1}}</style>`,
);

// Bars: one stuck to the top, one fixed to the foot, a first screen as tall as the window, a picture loaded only when it
// comes into view, and a long page between them.
const BARRA = page(
  `<header style="position:sticky;top:0;height:50px;background:${ROJO};z-index:2"></header>
  <section style="height:100vh;background:${AMARILLO}"></section>
  ${block("#ffffff", 1500)}
  <img src="/imagen/tarde.png" loading="lazy" style="display:block;width:100%;height:200px">
  ${block("#ffffff", 100)}
  <nav style="position:fixed;left:0;right:0;bottom:0;height:60px;background:${AZUL};z-index:3"></nav>`,
);
// PLA-398: a strip that is no element: the app's own colour behind the phone's status bar.
const TIRA = page(block("#ffffff", 3000), `<style>body::before{content:"";position:fixed;top:0;left:0;right:0;height:24px;background:${ROJO};z-index:9}body::after{content:"";position:fixed;bottom:0;left:0;right:0;height:12px;background:${AZUL}}</style>`);

// PLA-I125-6: a window that never scrolls: a bar, a side menu, and a list that moves in a box of its own.
const ADENTRO = page(`<div style="height:100vh;display:flex;flex-direction:column;overflow:hidden">
  <header style="height:50px;flex:none;background:${ROJO}"></header>
  <div style="flex:1;min-height:0;display:flex">
    <aside style="width:200px;overflow-y:auto;background:${GRIS}"></aside>
    <main id="caja" style="flex:1;overflow-y:auto">${block(VERDE, 1500)}<section id="pagos" style="width:300px;height:120px;background:${MORADO}"></section>${block(VERDE, 400)}<div style="height:40px;background:${AZUL}"></div></main>
  </div></div>`);
// A page far longer than a photo, with what was asked for near its end.
const LARGA = page(`${block(VERDE, 11000)}<section id="pagos" style="margin-left:40px;width:300px;height:120px;background:${MORADO}"></section>${block(VERDE, 2000)}`);

const PARTE = page(`${block("#ffffff", 1400)}<section id="pagos" style="margin-left:40px;width:300px;height:120px;background:${MORADO}"></section>${block("#ffffff", 900)}
  <nav id="barra" style="position:fixed;left:0;right:0;bottom:0;height:60px;background:${AZUL}"></nav>`);

// The film page of the poster-colour case: a 30rem backdrop, a blurred glow behind the poster and a light fixed to the
// window. None of the three may colour more than its own place.
const POSTER = page(
  `<div style="position:fixed;inset:0;z-index:-1;pointer-events:none;background:linear-gradient(180deg, rgb(208 32 32 / .8), transparent)"></div>
  <div style="position:absolute;top:0;left:0;right:0;height:30rem;background:${ROJO};z-index:-1"></div>
  <div style="position:relative;width:200px;height:300px;margin:100px auto 0"><i style="position:absolute;inset:-18% -32%;z-index:-1;border-radius:999px;background:${ROJO};filter:blur(26px)"></i></div>
  <div style="height:2800px"></div>`,
  `<style>html{background:${CANVAS}}body{background:none;isolation:isolate}</style>`,
);
// The same page as it is really written since FIL-I93-5: the colour is the whole page's, in parts of its height.
const POSTER_PAGINA = page(
  `<article style="position:relative;isolation:isolate;height:3000px" class="ficha"></article>`,
  `<style>body{background:${CANVAS}}.ficha::before{content:'';position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg, rgb(200 0 0) 0%, rgb(200 0 0) 8%, rgb(100 0 0) 34%, rgb(20 0 0) 68%, rgb(0 0 0) 100%);animation:entra 300ms backwards}@keyframes entra{from{opacity:0}}</style>`,
);

// Sign-in: the form is dead until its script is up, as a React page's is before it hydrates; the answer is a cookie.
const ENTRAR = page(`<form><input name="correo"><input name="clave" type="password"><button>Entrar</button></form><script>
  window.next = {};
  setTimeout(() => {
    const f = document.querySelector('form');
    f.clave.__reactProps$ensayo = {};
    f.onsubmit = (e) => { e.preventDefault(); fetch('${LOGIN}', { method: 'POST', body: new URLSearchParams(new FormData(f)) }).then((r) => { if (r.ok) location.href = '/privado'; }); };
  }, 800);
  document.querySelector('form').onsubmit = (e) => e.preventDefault();</script>`);

const OVERLAY = page(`<h1>Citas</h1><nextjs-portal></nextjs-portal><script>document.querySelector('nextjs-portal').attachShadow({ mode: 'open' }).innerHTML = '<div><h1>Runtime Error</h1><p>Error: falta la tabla</p></div>';</script>`);

// PLA-I125-5: pages the live proxy adds its script to, each sent in a way that breaks a careless one. The part is below
// the first screen; a real press on its button turns it green, which must not happen while pointing. A message «press»
// presses at a point, since the page around the frame cannot.
const VIVA = (head = "", nonce = "") =>
  page(
    `<h1>Pagos</h1>${block("#ffffff", 1600)}<section id="pagos" style="width:100%;height:200px;background:${MORADO}"><button data-testid="pagar" style="width:300px;height:80px"><b>Pagar</b> ahora</button></section>${block("#ffffff", 900)}
  <script${nonce}>
    document.querySelector('button').onclick = () => { document.getElementById('pagos').style.background = '${VERDE}'; };
    addEventListener('message', (e) => { if (e.data.press) document.elementFromPoint(...e.data.press).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: e.data.press[0], clientY: e.data.press[1] })); });
  </script>`,
    head,
  );
export const VIVAS: Record<string, { html: string; csp?: string; encoding?: "gzip" | "br"; parts?: boolean }> = {
  "/vivo/llana": { html: VIVA() },
  "/vivo/gzip": { html: VIVA(), encoding: "gzip" },
  "/vivo/br": { html: VIVA(), encoding: "br" },
  "/vivo/partes": { html: VIVA(), encoding: "gzip", parts: true },
  "/vivo/partes-br": { html: VIVA(), encoding: "br", parts: true },
  "/vivo/llave": { html: VIVA("", ' nonce="ensayo123"'), csp: "default-src 'self'; script-src 'nonce-ensayo123' 'strict-dynamic'; style-src 'unsafe-inline'; frame-ancestors 'none'" },
  // No script of its own at all, and the page says so itself too.
  "/vivo/llave-en-la-pagina": { html: VIVA(`<meta http-equiv="Content-Security-Policy" content="script-src 'nonce-ensayo123' 'strict-dynamic'">`, ' nonce="ensayo123"') },
  "/vivo/cerrada": { html: VIVA(`<meta http-equiv="Content-Security-Policy" content="script-src 'none'">`), csp: "script-src 'none'; frame-ancestors 'self'" },
  // It hides when it is framed: nothing a proxy can lift.
  "/vivo/escondida": { html: VIVA("<script>if (self !== top) document.documentElement.insertAdjacentHTML('beforeend', '<style>body{display:none!important}</style>')</script>") },
};
const pack = { gzip: { whole: zlib.gzipSync, open: () => zlib.createGzip() }, br: { whole: zlib.brotliCompressSync, open: () => zlib.createBrotliCompress() } };

const PAGES: Record<string, string> = {
  "/inicio": page(`<h1>Inicio</h1>${block(VERDE, 200)}`),
  "/lenta": LENTA,
  "/ocupada": OCUPADA,
  "/colgada": COLGADA,
  "/inquieta": INQUIETA,
  "/grafica": GRAFICA,
  "/barra": BARRA,
  "/parte": PARTE,
  "/adentro": ADENTRO,
  "/larga": LARGA,
  "/tira": TIRA,
  "/poster": POSTER,
  "/poster-pagina": POSTER_PAGINA,
  [LOGIN]: ENTRAR,
  "/perdida-200": page(`<h1>Página no encontrada</h1><a href="/inicio">Volver</a>`),
  "/perdida-marca": page(`<p>Ups</p>`, `<meta name="next-error" content="not-found">`),
  "/sin-resultados": page(`<h1>No se encontraron películas</h1>${block(VERDE, 200)}`),
  "/roto-aviso": OVERLAY,
  "/roto-blanco": page(`<div id="root"></div><script>throw new Error('no se pudo dibujar')</script>`),
  "/ficha": fichaDePelicula(false),
  "/ficha-rota": fichaDePelicula(true),
  "/desvio-js": page(`<p>Un momento</p><script>setTimeout(() => location.replace('/inicio'), 200)</script>`),
  // The sign-in drawn at the page's own address, and two pages that ask for a password without being one.
  "/entrar-aqui": page(`<h1>Bienvenido</h1><form><input name="correo" type="email"><input name="clave" type="password"><label><input type="checkbox">Recordarme</label><button>Entrar</button></form>`),
  "/cambiar-clave": page(`${block(VERDE, 300)}<form><input name="actual" type="password"><input name="nueva" type="password"><button>Cambiar</button></form>`),
  "/alta": page(`${block(VERDE, 300)}<form><input name="nombre"><input name="correo" type="email"><input name="clave" type="password"><button>Crear cuenta</button></form>`),
  // Buttons no list of words foresees, and a site whose menu is there for everybody (PLA-398).
  ...Object.fromEntries(["Iniciar", "Continuar con correo", "Acceso", "Get started"].map((t, n) => [`/entrar-${n + 1}`, page(`<nav><a href="/inicio">Inicio</a><a href="/precios">Precios</a></nav><h1>Hola</h1><form><input name="correo" type="email"><input name="clave" type="password"><button>${t}</button></form>`)])),
  // An ordinary form may ask for an address and the password too; and a sign-in's button may say nothing of its own.
  // With no session these two send you to the sign-in, as any page behind it does.
  "/cambiar-correo": page(`${block(VERDE, 300)}<h1>Tu cuenta</h1><form><input name="correo" type="email"><input name="clave" type="password"><button>Guardar</button></form>`),
  "/crear-usuario": page(`${block(VERDE, 300)}<form><input name="correo" type="email"><input name="clave" type="password" autocomplete="new-password"><button>Continuar</button></form>`),
  "/con-sesion": page(`${block(VERDE, 300)}<nav><a href="/inicio">Inicio</a><button>Cerrar sesión</button></nav><h1>Conectar otra cuenta</h1><form><input name="correo" type="email"><input name="clave" type="password"><button>Entrar</button></form>`),
  "/entrar-continuar": page(`<h1>Hola de nuevo</h1><form><input name="correo" type="email"><input name="clave" type="password"><button>Continuar</button></form>`),
  "/desvio-entrar": page(`<p>Un momento</p><script>setTimeout(() => location.replace('${LOGIN}'), 200)</script>`),
};

export async function abrirEnsayo(): Promise<Ensayo> {
  const rows = new Map<string, string>();
  const passwords = new Map<string, string>();
  const sessions = new Map<string, string>();
  const timers = new Set<NodeJS.Timeout>();
  const later = (ms: number, f: () => void) => {
    const t = setTimeout(() => (timers.delete(t), f()), ms);
    timers.add(t);
  };
  const picture = await sharp({ create: { width: 30, height: 20, channels: 3, background: MORADO } }).png().toBuffer();

  const answer = (q: IncomingMessage, s: ServerResponse) => {
    const at = new URL(q.url!, "http://ensayo").pathname;
    const html = (body: string, status = 200) => s.writeHead(status, { "content-type": "text/html; charset=utf-8" }).end(body);
    const json = (x: unknown) => s.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(x));
    const png = () => s.writeHead(200, { "content-type": "image/png" }).end(picture);
    if (at === LOGIN && q.method === "POST") {
      let body = "";
      q.on("data", (d) => (body += String(d)));
      q.on("end", () => {
        const f = new URLSearchParams(body);
        const user = f.get("correo") ?? "";
        if (!passwords.has(user) || passwords.get(user) !== f.get("clave")) return void s.writeHead(401).end();
        const sid = `s${sessions.size + 1}`;
        sessions.set(sid, user);
        later(300, () => s.writeHead(204, { "set-cookie": `sid=${sid}; Path=/; HttpOnly` }).end());
      });
      return;
    }
    if (at === "/privado") {
      const user = sessions.get(/sid=(\w+)/.exec(q.headers.cookie ?? "")?.[1] ?? "");
      if (!user) return void s.writeHead(307, { location: LOGIN }).end();
      // Slow enough that two photos taken at once are under way at the same time.
      return later(600, () => html(page(`<h1>${user}</h1>${block(CUENTAS[user]!, 300)}`)));
    }
    if (at === "/vetado") return html(page("<h1>Solo administradores</h1>"), 403);
    if (at === "/vencido") return html(page("<h1>Tu sesión venció</h1>"), 401);
    if (at.startsWith("/citas/")) {
      const color = rows.get(at.slice("/citas/".length));
      return color ? html(page(`<h1>Cita</h1>${block(color, 300)}`)) : html(page("<h1>Nada</h1>"), 404);
    }
    if (at === "/datos/lentos") return later(2_000, () => json({ color: VERDE }));
    if (at === "/datos/rapidos") return later(100, () => json({}));
    if (at === "/datos/nunca") return; // never answered
    if (at === "/imagen/lenta.png") return later(1_200, png);
    if (at === "/imagen/tarde.png") return later(500, png);
    if (at === "/roto") return html(page("<h1>Error interno</h1>"), 500);
    if (at === "/desvio") return void s.writeHead(302, { location: "/inicio" }).end();
    if (at === "/favicon.ico") return void s.writeHead(204).end();
    const viva = VIVAS[at];
    if (viva) {
      const { html: body, csp, encoding, parts } = viva;
      const head = { "content-type": "text/html; charset=utf-8", "x-frame-options": "DENY", etag: '"ensayo"', ...(csp ? { "content-security-policy": csp } : {}), ...(encoding ? { "content-encoding": encoding } : {}) };
      const whole = encoding ? pack[encoding].whole(body) : Buffer.from(body);
      if (!parts) return void s.writeHead(200, { ...head, "content-length": whole.length }).end(whole);
      // The first part ends in the middle of the head's tag, the second one in the middle of the page.
      const z = pack[encoding!].open();
      z.pipe(s.writeHead(200, head));
      const cuts = [body.indexOf("<head>") + 3, body.indexOf("</h1>") + 5];
      z.write(body.slice(0, cuts[0]));
      z.flush();
      later(200, () => (z.write(body.slice(cuts[0], cuts[1])), z.flush()));
      return later(900, () => z.end(body.slice(cuts[1])));
    }
    if (at === "/vivo/pagina.txt") return void s.writeHead(200, { "content-type": "text/plain", "content-encoding": "gzip", "x-frame-options": "DENY" }).end(zlib.gzipSync("<html><head></head></html>"));
    // PLA-398: the account's page with a neutral button, and with no session the sign-in drawn in its place, the same fields.
    if ((at === "/cambiar-correo" || at === "/con-sesion") && !sessions.has(/sid=(\w+)/.exec(q.headers.cookie ?? "")?.[1] ?? "")) return void s.writeHead(307, { location: LOGIN }).end();
    if (at === "/mi-correo") return html(sessions.has(/sid=(\w+)/.exec(q.headers.cookie ?? "")?.[1] ?? "") ? page(`${block(VERDE, 300)}<h1>Tu correo</h1><form><input name="correo" type="email"><input name="clave" type="password"><button>Continuar</button></form>`) : PAGES["/entrar-continuar"]!);
    const known = PAGES[at];
    return known ? html(known) : html(page("<h1>Nada por aquí</h1>"), 404);
  };
  const server = createServer(answer);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    sembrar: (id, color) => !rows.has(id) && !!rows.set(id, color),
    clave: (user, password) => void passwords.set(user, password),
    close: async () => {
      for (const t of timers) clearTimeout(t);
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}
