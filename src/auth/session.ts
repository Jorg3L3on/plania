import { createHmac, timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { setCookie } from "hono/cookie";

// Handoff §7: cookie plania_session = v1.<exp>.<sig>, HMAC-SHA256 with SESSION_SECRET.
// No sessions table. exp is unix seconds.
export const SESSION_COOKIE = "plania_session";
// PLA-394: its name over HTTPS (the tailnet). A browser keeps a __Host- cookie only when it is Secure, of this very host
// and of path /, so nothing served on another port of the same name can put a second one in front of it.
export const SECURE_SESSION_COOKIE = `__Host-${SESSION_COOKIE}`;
export const SESSION_MAX_AGE = 2592000; // 30 days

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || Buffer.byteLength(s) < 32) throw new Error("SESSION_SECRET must be at least 32 bytes");
  return s;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function createSession(now = Date.now()): string {
  const exp = Math.floor(now / 1000) + SESSION_MAX_AGE;
  const payload = `v1.${exp}`;
  return `${payload}.${sign(payload)}`;
}

export function verifySession(value: string | undefined, now = Date.now()): boolean {
  if (!value) return false;
  const parts = value.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const [, expStr, sig] = parts as [string, string, string];
  if (!/^\d+$/.test(expStr)) return false;
  const expected = Buffer.from(sign(`v1.${expStr}`));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;
  return Number(expStr) > Math.floor(now / 1000);
}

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
export const hasSession = (c: Context): boolean => sessionIn(c.req.header("Cookie")) !== null;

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

/** Signs this browser in. value: a session it already has, kept under the name this connection takes. */
export function startSession(c: Context, value = createSession()): void {
  const options = sessionCookieOptions(c.req.raw);
  setCookie(c, options.secure ? SECURE_SESSION_COOKIE : SESSION_COOKIE, value, options);
  // The name it had over HTTPS before.
  if (options.secure) setCookie(c, SESSION_COOKIE, "", { path: "/", maxAge: 0, secure: true });
}
export function endSession(c: Context): void {
  const { secure } = sessionCookieOptions(c.req.raw);
  for (const name of secure ? [SECURE_SESSION_COOKIE, SESSION_COOKIE] : [SESSION_COOKIE]) setCookie(c, name, "", { path: "/", maxAge: 0, secure });
}
