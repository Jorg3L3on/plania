// PLA-399: what must hold before Plania answers anybody (scripts/dev.ts).
import { serve } from "@hono/node-server";
import type http from "node:http";

/** Does it until it works. The last failure is thrown: the caller does not go on without it. */
export async function insist(fn: () => Promise<unknown>, { tries = 15, waitMs = 2_000, sleep = (ms: number): Promise<unknown> => new Promise((r) => setTimeout(r, ms)) } = {}): Promise<void> {
  for (let n = 1; ; n++) {
    try {
      await fn();
      return;
    } catch (e) {
      if (n >= tries) throw e;
      await sleep(waitMs);
    }
  }
}

// An app on the tailnet's one name can leave cookies there. Node refuses a request with 16 KB of headers (431), and that
// locked the owner out of Plania until he cleared his browser.
const HEADERS_MAX = 1_048_576;

/** Listens on both of this machine's own addresses, or on neither. A browser tries ::1 before 127.0.0.1 for «localhost»
 *  (PLA-394): another program there would be Plania to the owner, and be given his password and his page's key. Nothing
 *  Plania could show would reach him, so it does not start. */
export async function holdLoopback(fetch: (req: Request, env: never) => Response | Promise<Response>, port: number): Promise<http.Server[]> {
  const held: http.Server[] = [];
  for (const hostname of ["::1", "127.0.0.1"]) {
    const s = serve({ fetch: fetch as never, port, hostname, serverOptions: { maxHeaderSize: HEADERS_MAX } }) as http.Server;
    const e = await new Promise<NodeJS.ErrnoException | null>((r) => (s.once("error", r), s.once("listening", () => r(null))));
    if (!e) held.push(s);
    // A machine without IPv6 has nothing to hold there.
    else if (hostname !== "::1" || (e.code !== "EADDRNOTAVAIL" && e.code !== "EAFNOSUPPORT")) {
      await Promise.all(held.map((h) => new Promise((r) => h.close(r))));
      const at = `${hostname === "::1" ? "[::1]" : hostname}:${port}`;
      throw new Error(e.code === "EADDRINUSE" ? `Plania does not start: another program already listens on ${at}, and http://localhost:${port} could open that program instead. Stop it and start Plania again (lsof -nP -iTCP:${port} -sTCP:LISTEN names it).` : `Plania does not start: it cannot listen on ${at}: ${e.message}`);
    }
  }
  return held;
}
