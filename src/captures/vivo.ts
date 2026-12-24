// PLA-I52-5: En vivo. «Pruébala en vivo» opens the delivery's own copy already signed in, on the machine and, when the
// Mac has Tailscale, on the phone. Plania signs the test user in once (a fresh password, never kept), then serves
// the copy through a small proxy on a loopback port that adds that session to every request. Nothing listens on the
// LAN: the proxy binds 127.0.0.1 and refuses any other peer; `tailscale serve` forwards the tailnet to it, as it
// already does for Plania itself (docs/phone-access.md). Off with the delivery's copy. Nothing paid.
// PLA-I125-5: the same proxy fronts an initiative's room (src/captures/sala-viva.ts), inside Plania's own page. Cookies
// belong to a host and not to a port, so the owner's Plania session comes with every request to localhost:43xx: it is
// taken out here, and an app can never set one. What framing changes in an answer is in src/captures/vivo-html.ts.
// PLA-394: and on this machine the copy is opened on a name of its own (ROOM_HOST, src/auth/origin.ts) and answers to no
// other. Plania never answers on that one, so no cookie of the owner's goes there and nothing there reaches his. The
// app's own server is another matter: it can listen on any port of any name of this machine, so his cookie alone opens
// nothing (src/auth/session.ts).
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import http from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { projects } from "../db/schema.js";
import { ROOM_HOST } from "../auth/origin.js";
import { ToolError } from "../mcp/errors.js";
import { entregaEnv, entregaRead } from "./prueba.js";
import { sessionCookies } from "./run.js";
import { framedAnswer } from "./vivo-html.js";
import type { CaptureSettings } from "./settings.js";
import { findOnPath } from "../lib/claude-bin.js";
import { commandPath } from "../jobs/machine/run.js";
import { defineWords, say } from "../words.js";

// PLA-I2-10: the live copy's refusals and hints in the install's language; the Spanish is unchanged.
export const VIVO_WORDS = defineWords({
  es: {
    onlyHere: "Solo desde esta máquina o tu tailnet",
    noAnswer: "La copia de la entrega no responde",
    phoneHint: "Para abrirla en el teléfono, esta máquina necesita Tailscale (docs/phone-access.md).",
    notOn: "la copia de la entrega no está encendida",
    signInFailed: "No se pudo entrar con el usuario de prueba",
  },
  en: {
    onlyHere: "Only from this machine or your tailnet",
    noAnswer: "The delivery's copy does not answer",
    phoneHint: "To open it on the phone, this machine needs Tailscale (docs/phone-access.md).",
    notOn: "the delivery's copy is not on",
    signInFailed: "Could not sign in with the test user",
  },
});

export type VivoRead = {
  url: string | null; // what «Pruébala en vivo» opens (the tailnet address when there is one, else localhost)
  local_url: string | null;
  tailnet: boolean; // the phone can open it
  signed_in: boolean; // the proxy carries the test user's session
  user: string | null; // the test user, for «Copiar contraseña» when signing in did not work
  error: string | null;
  hint: string | null; // what to do so the phone can open it
};

type Target = { port: number; worktree: string | null };
export type Tailscale = { on(port: number, to: string): Promise<string | null>; off(port: number): Promise<void> };
export type VivoDeps = {
  target?: (slug: string) => Target | null;
  signIn?: (input: { base_url: string; checkout: string; settings: CaptureSettings }) => Promise<{ name: string; value: string }[]>;
  tailscale?: Tailscale | null;
};

type Cookie = { name: string; value: string };
/** What a proxy stands in front of. used: somebody asked the copy for something. framed: Plania shows it inside its own page; the origins that may frame it. */
export type FrontInput = { target: number; cookies: Cookie[]; used: () => void; framed?: { origins: () => string[] } };
export type Front = { port: number; local_url: string; tailnet_url: string | null; close: () => Promise<void> };
type Live = { front: Front; askedAt: number; read: Omit<VivoRead, "url" | "local_url"> };
// PLA-158 (F-27): the sockets each proxy passed through as an upgrade (the dev server's live reload). They are no
// longer the HTTP server's requests, so closeAllConnections() never ends them and server.close() waited for them.
const upgraded = new WeakMap<http.Server, Set<Socket>>();
const lives = new Map<string, Live>();
let deps: VivoDeps = {};
export function setVivoDeps(d: VivoDeps): void {
  deps = d;
}

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
export const isLoopback = (addr: string | undefined): boolean => !!addr && LOOPBACK.has(addr);

/** Plania's page is on the copies' own name, where it never answers: whoever asks is not Plania's page. */
const onRoomHost = (page: string | null | undefined): boolean => !!page && URL.canParse(page) && new URL(page).hostname === ROOM_HOST;

/** PLA-I125-5: Plania's own cookies (plania_session). No product app ever sees one, nor sets one. (PLA-394: a cookie with
 *  no name, "=plania_session=x", comes back as one of them.) */
const PLANIA_COOKIE = /^[\s=]*(?:__(?:Host|Secure)-)?plania_/i;
const foreign = (p: string) => !PLANIA_COOKIE.test(p);

// Request cookies plus the session's, the session winning on a name clash (the owner never has the app's login).
export function withSession(header: string | undefined, session: Cookie[]): string | undefined {
  const mine = new Map(session.map((c) => [c.name, c.value]));
  const theirs = (header ?? "")
    .split(";")
    .map((p) => p.trim())
    .filter((p) => p && foreign(p))
    .filter((p) => !mine.has(p.split("=")[0]!.trim()));
  return [...theirs, ...[...mine].map(([n, v]) => `${n}=${v}`)].join("; ") || undefined;
}

// PLA-91 (guided test PLA-86, F-15): the browser's Origin and Referer name the proxy (localhost:<proxy port>), while
// Host is rewritten to the copy. Next.js compares Origin with Host for Server Actions and answered every form post
// with 500 «Invalid Server Actions request», so nothing could be saved in the live copy. Both are rewritten to the
// copy's own origin when they point at this proxy (its port, on a name it answers to: PLA-394); any other origin is left
// as it is.
export function toCopyOrigin(value: string | undefined, proxyPort: number, target: number, names: readonly string[]): string | undefined {
  if (!value) return value;
  try {
    const u = new URL(value);
    if (Number(u.port) !== proxyPort || !names.includes(u.hostname)) return value;
    return `http://localhost:${target}${value.slice(u.origin.length)}`;
  } catch {
    return value;
  }
}

// A redirect to the copy's own origin becomes a path, so the browser stays on the proxy.
export function localLocation(location: string, target: number): string {
  try {
    const u = new URL(location);
    if ((u.hostname === "localhost" || u.hostname === "127.0.0.1") && Number(u.port) === target) return u.pathname + u.search + u.hash;
  } catch {
    // already a path
  }
  return location;
}

/** PLA-394: the app's own cookies, kept here for its frame. On the other loopback name the frame is another site to the
 *  browser, which then keeps none of them: a language, a cart, a form's key would be lost between two pages. One person
 *  uses the copy, so one jar is enough. What the browser does send (the copy in a tab of its own) wins over it. */
export function cookieJar() {
  const kept = new Map<string, { value: string; path: string }>();
  return {
    keep(lines: string[]): void {
      for (const line of lines) {
        const [pair = "", ...attributes] = line.split(";");
        const at = pair.indexOf("=");
        const name = pair.slice(0, at).trim();
        if (at < 1 || !name || line.length > 4096) continue;
        const said = new Map(attributes.map((a) => [a.split("=")[0]!.trim().toLowerCase(), a.slice(a.indexOf("=") + 1).trim()]));
        const age = said.has("max-age") ? Number(said.get("max-age")) : said.has("expires") ? Date.parse(said.get("expires")!) - Date.now() : 1;
        kept.delete(name);
        if (age <= 0) continue;
        kept.set(name, { value: pair.slice(at + 1).trim(), path: said.get("path")?.startsWith("/") ? said.get("path")! : "/" });
        if (kept.size > 50) kept.delete(kept.keys().next().value!);
      }
    },
    /** The request's cookies with the kept ones it lacks. */
    fill(header: string | undefined, url: string): string | undefined {
      const has = new Set((header ?? "").split(";").map((p) => p.split("=")[0]!.trim()));
      const at = url.split("?")[0]!;
      const under = (path: string) => path === "/" || at === path || at.startsWith(path.endsWith("/") ? path : `${path}/`);
      const mine = [...kept].filter(([n, c]) => !has.has(n) && under(c.path)).map(([n, c]) => `${n}=${c.value}`);
      return [...(header ? [header] : []), ...mine].join("; ") || undefined;
    },
  };
}

/** Said by an app to the browser about its whole host, which on the tailnet is Plania's too: it would sign the owner out. */
const ABOUT_THE_HOST = ["clear-site-data", "strict-transport-security"];

/** PLA-394: whether a request comes from the copy's own pages, or opens one. The proxy adds the test account's session to
 *  whatever it lets through, so a page elsewhere in the owner's browser could post with it. Same rule as a Lax cookie:
 *  from another page only a visit is let in. One with no word of where it comes from is a program on this machine. */
export function mayAsk(q: { method?: string; headers: http.IncomingHttpHeaders }, own: (origin: string) => boolean): boolean {
  const h = q.headers;
  const visit = q.method === "GET" || q.method === "HEAD";
  const site = h["sec-fetch-site"];
  if (site !== undefined) return site === "same-origin" || site === "none" || (visit && h["sec-fetch-mode"] === "navigate" && /^(document|iframe|frame)$/.test(String(h["sec-fetch-dest"])));
  return h.origin === undefined || own(h.origin);
}

function proxy(f: FrontInput, names: () => string[], jar: ReturnType<typeof cookieJar> | null): http.Server {
  const own = (req: http.IncomingMessage) => (origin: string) => toCopyOrigin(origin, req.socket.localPort ?? 0, f.target, names()) === `http://localhost:${f.target}`;
  /** From this machine, and asked by a name this proxy answers to: a page elsewhere cannot reach it by pointing its own
   *  name here, and the copy never opens on the name of Plania's page. */
  const known = (req: http.IncomingMessage): boolean => isLoopback(req.socket.remoteAddress) && names().includes((req.headers.host ?? "").toLowerCase().replace(/:\d+$/, ""));
  /** The request as the copy gets it. */
  const toApp = (req: http.IncomingMessage): http.OutgoingHttpHeaders => {
    const headers = { ...req.headers, host: `localhost:${f.target}` } as http.OutgoingHttpHeaders;
    for (const k of ["origin", "referer"] as const) {
      const v = toCopyOrigin(req.headers[k], req.socket.localPort ?? 0, f.target, names());
      if (v) headers[k] = v;
    }
    const sent = withSession(req.headers.cookie, f.cookies);
    const cookie = jar ? jar.fill(sent, req.url ?? "/") : sent;
    if (cookie) headers.cookie = cookie;
    else delete headers.cookie;
    // PLA-394: the tailnet's proxy says who the owner is (his address, his name): not the app's business.
    for (const k of Object.keys(headers)) if (k === "x-forwarded-host" || k.startsWith("tailscale-")) delete headers[k];
    return headers;
  };
  /** The app's answer without what it may not say. */
  const fromApp = (r: http.IncomingMessage): http.IncomingHttpHeaders => {
    const out = { ...r.headers };
    for (const k of ABOUT_THE_HOST) delete out[k];
    if (typeof out.location === "string") out.location = localLocation(out.location, f.target);
    if (out["set-cookie"]) {
      out["set-cookie"] = out["set-cookie"].filter(foreign);
      jar?.keep(out["set-cookie"]);
      if (!out["set-cookie"].length) delete out["set-cookie"];
    }
    return out;
  };

  const server = http.createServer((req, res) => {
    if (!known(req) || !mayAsk(req, own(req))) {
      res.writeHead(403).end(say(VIVO_WORDS).onlyHere);
      return;
    }
    f.used();
    const headers = toApp(req);
    // Asked for by a frame (a browser that does not say is taken as one); the same page in its own tab is left alone.
    const dest = req.headers["sec-fetch-dest"];
    const framed = f.framed && (dest === undefined || dest === "iframe") ? f.framed : null;
    // Only what the proxy can open again: the page is added to on its way.
    if (framed && headers["accept-encoding"]) headers["accept-encoding"] = "gzip, br";
    const up = http.request({ host: "127.0.0.1", port: f.target, method: req.method, path: req.url, headers }, (r) => {
      const out = fromApp(r);
      if (framed) return framedAnswer(req, r, out, res, framed.origins());
      res.writeHead(r.statusCode ?? 502, out);
      r.pipe(res);
    });
    up.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
      res.end(say(VIVO_WORDS).noAnswer);
    });
    // The owner left the page while it was still arriving: the copy stops writing it.
    res.once("close", () => up.destroy());
    req.pipe(up);
  });
  // Dev servers keep a socket open for live reload: once both sides agreed, what they say passes straight through.
  const open = new Set<Socket>();
  upgraded.set(server, open);
  server.on("upgrade", (req, socket: Socket, head) => {
    // PLA-394: a browser lets any page open a socket anywhere and says which one it is: only the copy's own may, since
    // this one goes in signed in.
    const origin = req.headers.origin;
    if (!known(req) || (origin !== undefined && !own(req)(origin))) {
      socket.destroy();
      return;
    }
    f.used();
    open.add(socket);
    socket.once("close", () => open.delete(socket));
    const up = http.request({ host: "127.0.0.1", port: f.target, method: req.method, path: req.url, headers: toApp(req), agent: false });
    const answer = (r: http.IncomingMessage, more: string[]) => {
      const lines = Object.entries(fromApp(r)).flatMap(([k, v]) => [v ?? []].flat().map((one) => `${k}: ${one}`));
      socket.write([`HTTP/1.1 ${r.statusCode} ${r.statusMessage}`, ...lines.filter((l) => !more.length || !/^(connection|content-length|transfer-encoding):/i.test(l)), ...more].join("\r\n") + "\r\n\r\n");
    };
    up.on("upgrade", (r, theirs: Socket, first) => {
      if (socket.destroyed) return void theirs.destroy();
      answer(r, []);
      if (first.length) socket.write(first);
      if (head.length) theirs.write(head);
      theirs.pipe(socket).pipe(theirs);
      theirs.on("error", () => socket.destroy());
      // PLA-332: pipe() never closes the other side. stopVivo destroys the owner's socket, and the connection on to
      // the dev server stayed open (the test process never exited; a stopped copy kept a dangling live-reload socket).
      socket.once("close", () => theirs.destroy());
      theirs.once("close", () => socket.destroy());
    });
    // It said no: that is the whole answer, and nothing more passes on this connection.
    up.on("response", (r) => {
      answer(r, ["connection: close", "content-length: 0"]);
      socket.end();
      r.destroy();
    });
    up.on("error", () => socket.destroy());
    socket.on("error", () => up.destroy());
    socket.once("close", () => up.destroy());
    up.end();
  });
  return server;
}

// The machine's Tailscale CLI, when there is one: `tailscale serve --bg --https=<port> <to>`, and its DNS name.
// PLA-I2-19: then the one on PATH (Linux packages put it in /usr/bin), with the usual folders added.
export function tailscaleBin(env: NodeJS.ProcessEnv = process.env, exists: (p: string) => boolean = existsSync): string | null {
  for (const p of [env.PLANIA_TAILSCALE_BIN, "/Applications/Tailscale.app/Contents/MacOS/Tailscale", "/usr/local/bin/tailscale", "/opt/homebrew/bin/tailscale"]) if (p && exists(p)) return p;
  return findOnPath("tailscale", { ...env, PATH: commandPath(env.PATH ?? "") }, exists);
}
const run = (bin: string, args: string[]) =>
  new Promise<{ code: number; out: string }>((resolve) =>
    execFile(bin, args, { timeout: 20_000 }, (err, stdout) => resolve({ code: err ? 1 : 0, out: String(stdout) })),
  );
export function realTailscale(): Tailscale | null {
  const bin = tailscaleBin();
  if (!bin) return null;
  return {
    async on(port, to) {
      if ((await run(bin, ["serve", "--bg", `--https=${port}`, to])).code !== 0) return null;
      const st = await run(bin, ["status", "--json"]);
      try {
        const dns = String((JSON.parse(st.out) as { Self?: { DNSName?: string } }).Self?.DNSName ?? "").replace(/\.$/, "");
        return dns ? `https://${dns}:${port}` : null;
      } catch {
        return null;
      }
    },
    async off(port) {
      await run(bin, ["serve", `--https=${port}`, "off"]);
    },
  };
}

// PLA-111 (guided test PLA-86, F-33): each «encender» got a random port, so a tab or a phone bookmark from the last
// try pointed nowhere. A project's live copy now asks for the same port every time (4300–4399 by its slug) and
// takes any free one only when that one is busy.
export const VIVO_BASE = 4300;
export const vivoPort = (slug: string): number => VIVO_BASE + ([...slug].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % 100);
const listenOn = (server: http.Server, port: number, host: string) =>
  new Promise<boolean>((resolve, reject) => {
    const fail = (e: NodeJS.ErrnoException) => (e.code === "EADDRINUSE" && port !== 0 ? resolve(false) : reject(e));
    server.once("error", fail);
    server.listen(port, host, () => {
      server.off("error", fail);
      resolve(true);
    });
  });

/** PLA-399: the same proxy on both of this machine's own addresses, or on neither: a browser tries ::1 first for
 *  en-vivo.localhost, and the app's own server could be listening there, without the proxy in between. */
async function holdBoth(make: () => http.Server, first: number): Promise<{ port: number; servers: http.Server[] }> {
  for (const wanted of [first, 0, 0, 0, 0, 0]) {
    const four = make();
    if (!(await listenOn(four, wanted, "127.0.0.1"))) continue;
    const port = (four.address() as AddressInfo).port;
    const six = make();
    try {
      if (await listenOn(six, port, "::1")) return { port, servers: [four, six] };
    } catch (e) {
      // A machine without IPv6 has nothing to hold there.
      if (["EADDRNOTAVAIL", "EAFNOSUPPORT"].includes((e as NodeJS.ErrnoException).code ?? "")) return { port, servers: [four] };
      four.close();
      throw e;
    }
    four.close();
  }
  throw new Error("no free port for the live app");
}

/** Puts the proxy in front of a copy: on its own port of 4300-4399 by name (any free one when that is busy), and on the
 *  tailnet when the machine has Tailscale. */
export async function openFront(name: string, f: FrontInput): Promise<Front> {
  let tailnet_url: string | null = null;
  const jar = f.framed ? cookieJar() : null;
  const { port, servers } = await holdBoth(() => proxy(f, () => [ROOM_HOST, ...(tailnet_url ? [new URL(tailnet_url).hostname] : [])], jar), vivoPort(name));
  const ts = deps.tailscale === undefined ? realTailscale() : deps.tailscale;
  tailnet_url = ts ? await ts.on(port, `http://127.0.0.1:${port}`).catch(() => null) : null;
  return {
    port,
    local_url: `http://${ROOM_HOST}:${port}`,
    tailnet_url,
    // PLA-158 (F-27): a tab the owner left open on the live copy holds its live-reload socket (and keep-alive
    // requests) for as long as it stays open, and close() waited for them: a later delivery's photo pass, which stops
    // this proxy with the old copy, waited 1266 s. Every connection is ended first, and the wait is bounded.
    async close() {
      const closed = Promise.all(servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
      for (const server of servers) {
        server.closeAllConnections?.();
        for (const s of upgraded.get(server) ?? []) s.destroy();
      }
      await Promise.race([closed, new Promise<void>((resolve) => setTimeout(resolve, STOP_WAIT_MS).unref?.())]);
      if (ts && tailnet_url) await ts.off(port).catch(() => undefined);
    },
  };
}

/** PLA-394: how long an app's own traffic can keep a copy on: a page that never stops asking is not somebody using it. */
export const MAX_ON_MS = 2 * 60 * 60_000;

// Starts (or returns) the live copy of a project's delivery. The delivery's copy must be on (F2). page: the origin of
// Plania's page that asks.
export async function startVivo(db: Db, slug: string, page?: string | null): Promise<VivoRead> {
  if (onRoomHost(page)) throw new ToolError("INVALID_FILTER", { field: "origin", hint: "the live app opens from Plania's own page only" });
  const had = lives.get(slug);
  if (had) {
    had.askedAt = Date.now();
    return vivoRead(slug)!;
  }
  const [p] = await db.select().from(projects).where(eq(projects.slug, slug)).limit(1);
  if (!p) throw new ToolError("PROJECT_NOT_FOUND", { project: slug });
  const settings = p.settings.capture;
  if (!settings) throw new ToolError("INVALID_FILTER", { field: "settings.capture", hint: "the project has no capture settings" });
  const e = entregaRead(slug);
  const target = deps.target ? deps.target(slug) : e && e.phase === "live" && e.port ? { port: e.port, worktree: e.worktree } : null;
  if (!target) throw new ToolError("INVALID_FILTER", { field: "entrega", hint: say(VIVO_WORDS).notOn });

  const user = settings.session?.user ?? null;
  let cookies: Cookie[] = [];
  let error: string | null = null;
  if (settings.session) {
    try {
      cookies = await (deps.signIn ?? sessionCookies)({ base_url: `http://localhost:${target.port}`, checkout: target.worktree ?? "", settings, env: entregaEnv(slug) });
      if (!cookies.length) error = say(VIVO_WORDS).signInFailed;
    } catch (err) {
      error = err instanceof Error ? err.message.split("\n")[0]!.slice(0, 200) : String(err);
    }
  }
  // PLA-I125-5: using it keeps it on; before, only the screen reading its state did.
  const live = { askedAt: Date.now() } as Live;
  live.front = await openFront(slug, {
    target: target.port,
    cookies,
    used: () => {
      if (Date.now() - live.askedAt < MAX_ON_MS) entregaRead(slug);
    },
  });
  live.read = {
    tailnet: !!live.front.tailnet_url,
    signed_in: !settings.session || cookies.length > 0,
    user,
    error,
    hint: live.front.tailnet_url ? null : say(VIVO_WORDS).phoneHint,
  };
  lives.set(slug, live);
  return vivoRead(slug)!;
}

export function vivoRead(slug: string): VivoRead | null {
  const l = lives.get(slug);
  return l ? { url: l.front.tailnet_url ?? l.front.local_url, local_url: l.front.local_url, ...l.read } : null;
}

const STOP_WAIT_MS = 2_000;

// Off: the proxy closes and its tailnet entry goes. Called when the delivery's copy stops.
export async function stopVivo(slug: string): Promise<void> {
  const l = lives.get(slug);
  if (!l) return;
  lives.delete(slug);
  await l.front.close();
}

export async function stopAllVivo(): Promise<void> {
  for (const slug of [...lives.keys()]) await stopVivo(slug);
}
