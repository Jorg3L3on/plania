// The owner's session. PLA-394: two halves, because a browser gives a cookie to every port of its host, so the server of
// a product app running on this machine can be handed it by one click.
//   the cookie    plania_session = v2.<issued, unix ms>.<id>.<sig>, HMAC-SHA256 with SESSION_SECRET. HttpOnly;
//   the page key  given once, at sign-in, to Plania's own page, which keeps it in its storage (a browser keeps that by
//                 port too) and sends it as X-Plania-Page. Nothing answers it to somebody who only has the cookie.
// hasSession asks for both. What a browser loads by itself cannot carry a header: the stream and the downloads take the view
// key in their address (?ver=, it opens nothing else), and a picture opens with the cookie alone (PICTURES). An address
// stays in lists and logs, so that key is <until, unix ms>.<sig> and lasts minutes (PLA-399); the page asks for another.
// A session ends in 30 days, when he signs out, or when he signs out everywhere (src/auth/revoked.ts).
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { setCookie } from "hono/cookie";
import { isRevoked } from "./revoked.js";

export const SESSION_COOKIE = "plania_session";
// PLA-394: its name over HTTPS (the tailnet). A browser keeps a __Host- cookie only when it is Secure, of this very host
// and of path /, so nothing served on another port of the same name can put a second one in front of it.
export const SECURE_SESSION_COOKIE = `__Host-${SESSION_COOKIE}`;
export const SESSION_MAX_AGE = 2592000; // 30 days
const GO_ON_MS = 23 * 86_400_000; // signing in with a week or more left goes on with the same session

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || Buffer.byteLength(s) < 32) throw new Error("SESSION_SECRET must be at least 32 bytes");
  return s;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}
function same(expected: string, given: string | undefined): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(given ?? "");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createSession(now = Date.now()): string {
  const payload = `v2.${now}.${randomBytes(12).toString("base64url")}`;
  return `${payload}.${sign(payload)}`;
}

/** When a session was made (unix ms) and its id. One made before PLA-394 (v1) had neither, nor a page key: it is over. */
export function sessionParts(value: string | undefined): { issued: number; id: string } | null {
  const m = /^(v2\.(\d{1,15})\.([\w-]{16}))\.([\w-]+)$/.exec(value ?? "");
  return m && same(sign(m[1]!), m[4]) ? { issued: Number(m[2]), id: m[3]! } : null;
}
export function verifySession(value: string | undefined, now = Date.now()): boolean {
  const s = sessionParts(value);
  return !!s && s.issued + SESSION_MAX_AGE * 1000 > now && !isRevoked(s);
}

export const PAGE_KEY_HEADER = "X-Plania-Page";
export const VIEW_KEY_HEADER = "X-Plania-View";
export const pageKey = (session: string): string => sign(`page ${session}`);
export const VIEW_KEY_MS = 5 * 60_000;
export function viewKey(session: string, now = Date.now()): string {
  const until = now + VIEW_KEY_MS;
  return `${until}.${sign(`view ${until} ${session}`)}`;
}
function viewKeyHolds(session: string, given: string | undefined, now = Date.now()): boolean {
  const m = /^(\d{1,15})\.([\w-]+)$/.exec(given ?? "");
  return !!m && Number(m[1]) > now && same(sign(`view ${m[1]} ${session}`), m[2]);
}

const at = (paths: string[]): RegExp => new RegExp(`^/api/(${paths.join("|").replaceAll(":", "[^/]+")})$`);
/** What a browser loads by itself and is not a picture: the live stream and the downloads. */
const VIEWS = at(["events", "help-report", "export-all", "export/:", "company/export\\.tar", "company/projects/:/marca/zip"]);
/** The pictures of an <img>. Each answers a picture's bytes and changes nothing. */
const PICTURES = at([
  "projects/:/captures/[^/]+\\.png",
  "projects/:/probador/:/imagen",
  "company/projects/:/logo(/versions/:|/marks/:/:)?",
  "company/projects/:/marca/(file|made/:)",
  "company/projects/:/tasks/:/images/:",
  "company/projects/:/ideas/:/frames/:",
  "company/projects/:/team/:/references/:/file",
]);
export const opensAs = (method: string, path: string): "view" | "picture" | "page" => (method !== "GET" && method !== "HEAD" ? "page" : VIEWS.test(path) ? "view" : PICTURES.test(path) ? "picture" : "page");

/** The owner's session in a request's cookies, or null. PLA-394: every cookie of either name is tried, not the first one:
 *  a page on another port may add its own `plania_session` with a longer path, which a browser sends before the real one
 *  and would lock the owner out. */
export function sessionIn(cookies: string | null | undefined, now = Date.now()): { name: string; value: string } | null {
  for (const part of (cookies ?? "").split(";")) {
    const at = part.indexOf("=");
    const name = part.slice(0, at).trim();
    if (at < 0 || (name !== SESSION_COOKIE && name !== SECURE_SESSION_COOKIE)) continue;
    const value = part.slice(at + 1).trim();
    if (verifySession(value, now)) return { name, value };
  }
  return null;
}
/** The owner, on Plania's own page: his cookie, and the key only that page has. */
export function hasSession(c: Context): boolean {
  const s = sessionIn(c.req.header("Cookie"));
  if (!s) return false;
  const how = opensAs(c.req.method, c.req.path);
  return how === "picture" || same(pageKey(s.value), c.req.header(PAGE_KEY_HEADER)) || (how === "view" && viewKeyHolds(s.value, c.req.query("ver")));
}

// PLA-30: the cookie is Secure only when the browser really is on HTTPS: HTTPS directly, or HTTPS that a
// reverse proxy on this machine terminated (tailscale serve sends X-Forwarded-Proto: https). Plain http on a
// loopback host (localhost, 127.0.0.1, [::1]) gets a non-Secure cookie: Chrome and Firefox accept Secure
// cookies there, but Safari drops them, so the login looked like it worked and then silently did nothing.
// The forwarded header is trusted because the server binds 127.0.0.1: only this machine can reach it.
export function isSecureRequest(req: Request): boolean {
  const forwarded = req.headers.get("X-Forwarded-Proto")?.split(",")[0]?.trim().toLowerCase();
  if (forwarded) return forwarded === "https";
  return new URL(req.url).protocol === "https:";
}

export const sessionCookieOptions = (req: Request) =>
  ({
    httpOnly: true,
    secure: isSecureRequest(req),
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  }) as const;

/** Signs this browser in: the cookie, and the keys for the page that asked. PLA-399: a browser that is already in (another
 *  tab, where storage is closed and each keeps its own key; the dev server's port of the same name) goes on with that
 *  session: a new cookie would take the other page's place and leave its key worth nothing. */
export function startSession(c: Context): void {
  const current = sessionIn(c.req.header("Cookie"));
  const value = current && sessionParts(current.value)!.issued + GO_ON_MS > Date.now() ? current.value : createSession();
  keepSession(c, value);
  c.header(PAGE_KEY_HEADER, pageKey(value));
  c.header(VIEW_KEY_HEADER, viewKey(value));
}
/** A new view key, for the page that already holds its own (GET /api/session). */
export function giveViewKey(c: Context): void {
  const s = sessionIn(c.req.header("Cookie"));
  if (s) c.header(VIEW_KEY_HEADER, viewKey(s.value));
}
/** The cookie alone, under the name this connection takes: it never goes with a key. */
export function keepSession(c: Context, value: string): void {
  const options = sessionCookieOptions(c.req.raw);
  setCookie(c, options.secure ? SECURE_SESSION_COOKIE : SESSION_COOKIE, value, options);
  // The name it had over HTTPS before.
  if (options.secure) setCookie(c, SESSION_COOKIE, "", { path: "/", maxAge: 0, secure: true });
}
export function endSession(c: Context): void {
  const { secure } = sessionCookieOptions(c.req.raw);
  for (const name of secure ? [SECURE_SESSION_COOKIE, SESSION_COOKIE] : [SESSION_COOKIE]) setCookie(c, name, "", { path: "/", maxAge: 0, secure });
}
