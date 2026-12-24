// PLA-394: which page is asking. A cookie belongs to a host and not to a port, and SameSite takes every port of a host as
// the same site, so a page of a product app running on this machine sends the owner's session with whatever it asks of
// Plania. Its code is written by agents: it must not be able to act as him. One middleware, before every route:
//   a write with the session    only from Plania's own page: Origin, or Sec-Fetch-Site when there is none, says so. A
//                               browser always sends one of the two and a page cannot forge either; neither is refused;
//   a write with a body         and it is JSON (three routes take a file's bytes): a type that needs the browser to ask first;
//   a read of /api with it      refused when the browser says another page is asking.
// What this says is worth something about a browser only: a program with the cookie sends the headers it likes, and it is
// the page's key that stops it (src/auth/session.ts). Without the session only the doors where one starts or ends are
// looked at; the rest (agents, MCP, hooks, workers: a Bearer token) is not.
import type { MiddlewareHandler } from "hono";
import { isSecureRequest, keepSession, SECURE_SESSION_COOKIE, sessionIn } from "./session.js";

/** The name of this machine the product apps' copies are opened on (src/captures/vivo.ts). A cookie goes to every port of
 *  its host's name, so Plania never answers on this one: nobody can be signed in there, whichever of its own names
 *  (localhost, 127.0.0.1, both) he uses. Browsers take every *.localhost to this machine. */
export const ROOM_HOST = "en-vivo.localhost";

const READS = new Set(["GET", "HEAD", "OPTIONS"]);
/** The routes whose body is a file: a picture of a request, a logo, a seat's reference. */
const TAKES_A_FILE = /^\/api\/company\/projects\/[^/]+\/(tasks\/[^/]+\/images|logo\/upload|team\/[^/]+\/references\/file)$/;

/** The hosts (name and port) this request came to: its own, and the one a proxy on this machine says it was sent to
 *  (tailscale serve). A page cannot set either header on a request to another origin. */
function hostsOf(req: Request): string[] {
  const forwarded = req.headers.get("X-Forwarded-Host")?.split(",")[0]?.trim();
  return [req.headers.get("Host") ?? new URL(req.url).host, ...(forwarded ? [forwarded] : [])].map((h) => h.toLowerCase());
}

/** PLA-399: the names Plania answers on. A page elsewhere can point its own name at 127.0.0.1 (DNS rebinding) and be, to the
 *  browser, a page of that name's: it could try passwords and use up his tries. So only this machine's names, its tailnet's
 *  (*.ts.net: Tailscale gives those out, nobody else can point one here; the exact name is not asked for, since a
 *  Tailscale that does not answer would leave the phone out) and that of PLANIA_PUBLIC_URL, for another proxy in front. */
function isOurs(host: string): boolean {
  const name = host.replace(/:\d+$/, "");
  if (name === ROOM_HOST) return false;
  if (/^(localhost|127\.0\.0\.1|\[::1\]|([a-z0-9-]+\.)+localhost|([a-z0-9-]+\.)+ts\.net)$/.test(name)) return true;
  const configured = process.env.PLANIA_PUBLIC_URL?.trim();
  return !!configured && URL.canParse(configured) && new URL(configured).hostname === name;
}

/** The origin of the page asking when it is Plania's own, else null. */
export function ownPage(req: Request): string | null {
  const origin = req.headers.get("Origin");
  const hosts = hostsOf(req);
  if (origin === null) return req.headers.get("Sec-Fetch-Site") === "same-origin" ? `${isSecureRequest(req) ? "https" : "http"}://${hosts.at(-1)}` : null;
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return null; // "null": a sandboxed frame, a file
  }
  if (u.protocol !== "https:" && (u.protocol !== "http:" || isSecureRequest(req))) return null;
  return hosts.includes(u.host) ? u.origin : null;
}

const hasBody = (h: Headers): boolean => {
  const length = h.get("Content-Length");
  return h.has("Transfer-Encoding") || (length === null ? h.has("Content-Type") : Number(length) > 0);
};

/** Signing in, first start, signing out: a page elsewhere may not try passwords here and use up his tries. */
const DOORS = new Set(["/api/login", "/api/first-start", "/api/logout"]);

export const ownPageOnly: MiddlewareHandler = async (c, next) => {
  if (!hostsOf(c.req.raw).every(isOurs)) return c.json({ error: "FOREIGN_ORIGIN", hint: "Plania does not answer on this name; a proxy of your own goes in PLANIA_PUBLIC_URL" }, 403);
  const session = sessionIn(c.req.header("Cookie"));
  const h = c.req.raw.headers;
  if (!session) {
    // No word at all is a program: the install, a script.
    if (DOORS.has(c.req.path) && !READS.has(c.req.method) && (h.has("Origin") || h.has("Sec-Fetch-Site")) && !ownPage(c.req.raw)) return c.json({ error: "FOREIGN_ORIGIN" }, 403);
    return next();
  }
  if (READS.has(c.req.method)) {
    const site = h.get("Sec-Fetch-Site");
    if (c.req.path.startsWith("/api/") && (site === "same-site" || site === "cross-site")) return c.json({ error: "FOREIGN_ORIGIN" }, 403);
  } else {
    if (!ownPage(c.req.raw)) return c.json({ error: "FOREIGN_ORIGIN" }, 403);
    if (hasBody(h) && !/^application\/json\s*(;|$)/i.test(h.get("Content-Type") ?? "") && !TAKES_A_FILE.test(c.req.path)) return c.json({ error: "JSON_REQUIRED" }, 415);
  }
  await next();
  // Signed in over HTTPS before the cookie took its safer name: it takes it now, with no new sign-in.
  if (session.name !== SECURE_SESSION_COOKIE && isSecureRequest(c.req.raw) && !c.res.headers.has("Set-Cookie")) keepSession(c, session.value);
};

/** On every answer of the API: it is data for Plania's own page. Opened as a page of its own (a drawing an agent made is
 *  a document that can carry a script) it runs nothing, and no other page may frame it or load it. */
export const dataOnly: MiddlewareHandler = async (c, next) => {
  await next();
  const h = c.res.headers;
  const add = (name: string, value: string) => {
    if (!h.has(name)) c.header(name, value);
  };
  add("X-Content-Type-Options", "nosniff");
  add("Cross-Origin-Resource-Policy", "same-origin");
  add("X-Frame-Options", "DENY");
  add("Content-Security-Policy", `default-src 'none'; frame-ancestors 'none'${/^\s*attachment/i.test(h.get("Content-Disposition") ?? "") ? "" : "; sandbox"}`);
};

/** The policy of Plania's own page. Nobody frames it: a page on top of it could make the owner press what he does not see.
 *  And it frames no address of its own host: the live app (src/captures/sala-viva.ts) is shown on a name of its own, and
 *  may not take its frame to a port where the owner's cookie would go along. */
export function pagePolicy(host: string | undefined): string {
  const name = (host ?? "").toLowerCase().replace(/:\d+$/, "");
  const live = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/.test(name) ? `http://${ROOM_HOST}:* ` : "";
  return `frame-ancestors 'none'; frame-src ${live}https:; object-src 'none'; base-uri 'self'`;
}
