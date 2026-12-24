// PLA-I125-5: what the live proxy changes in an answer it gives to Plania's own frame, and nothing else does:
//   headers   X-Frame-Options goes, and frame-ancestors in the app's policy is replaced by Plania's own address, so
//             nobody else may frame the copy;
//   pages     an HTML document gets one script, at its very start (src/captures/vivo-overlay.ts). It is opened when it
//             comes compressed, and a page that arrives in parts still does. Any other answer passes byte for byte.
import { randomBytes } from "node:crypto";
import type { IncomingHttpHeaders, IncomingMessage, OutgoingHttpHeaders, ServerResponse } from "node:http";
import { pipeline, Transform, type Duplex } from "node:stream";
import zlib from "node:zlib";
import { overlayScript } from "./vivo-overlay.js";

type Directive = { name: string; values: string[] };
const parse = (policy: string): Directive[] =>
  policy
    .split(";")
    .map((d) => d.trim().split(/\s+/))
    .filter((d) => d[0])
    .map(([name, ...values]) => ({ name: name!.toLowerCase(), values }));
const NONCE = /^'nonce-(.+)'$/;
/** The directive that rules an inline script, or null when the policy says nothing about scripts. */
const scripts = (p: Directive[]): Directive | null => ["script-src-elem", "script-src", "default-src"].map((n) => p.find((d) => d.name === n)).find((d) => d) ?? null;
const allowsInline = (d: Directive): boolean => d.values.includes("'unsafe-inline'") && !d.values.some((v) => /^'(nonce|sha\d+)-/.test(v) || v === "'strict-dynamic'");

/** The app's policies (several come joined by commas) for a page Plania frames. nonce: what its script must carry. */
export function framedPolicy(csp: string | undefined, origins: string[]): { csp: string; nonce: string | null } {
  const policies = (csp ?? "").split(",").map(parse).filter((p) => p.length);
  const strict = policies.map(scripts).filter((d): d is Directive => !!d && !allowsInline(d));
  // The page's own nonce when it has one: its framework may put it on scripts it adds later.
  const own = strict.flatMap((d) => d.values.map((v) => NONCE.exec(v)?.[1])).find((n) => n);
  const nonce = strict.length ? (own ?? randomBytes(16).toString("base64")) : null;
  for (const d of strict) if (!d.values.includes(`'nonce-${nonce}'`)) d.values = [...d.values.filter((v) => v !== "'none'"), `'nonce-${nonce}'`];
  const kept = policies.map((p) => p.filter((d) => d.name !== "frame-ancestors")).filter((p) => p.length);
  return { csp: [...kept, [{ name: "frame-ancestors", values: origins.length ? origins : ["'none'"] }]].map((p) => p.map((d) => [d.name, ...d.values].join(" ")).join("; ")).join(", "), nonce };
}

// What may come before a page's first script: a byte-order mark, blanks, comments, the doctype, <html> and <head>, in any
// order. The parser opens the head by itself where there is none.
const LEADS = ["<!--", "<!doctype", "<html", "<head"];
const BLANK = /[ \t\r\n\f]/;
const MAX_LEAD = 64 * 1024;

/** Reads a page's start one byte at a time, and each byte once however it is cut (PLA-394). feed answers whether more is
 *  needed; end is where the last whole one of those ended. */
function leadReader() {
  let at = 0;
  let end = 0;
  let inside: "between" | "name" | "comment" | "tag" = "between";
  let name = "";
  let dashes = 0;
  let quote = "";
  const over = (): void => {
    inside = "between";
    end = at;
  };
  /** False once this byte says the page has begun. */
  const byte = (ch: string): boolean => {
    at += 1;
    if (inside === "between") {
      if (BLANK.test(ch) || (at <= 3 && ch === "\xEF\xBB\xBF"[at - 1])) end = at;
      else if (ch === "<") [inside, name] = ["name", ch];
      else return false;
    } else if (inside === "name") {
      if (name.length > 4 && LEADS.includes(name)) {
        // <header> is not <head>, and a doctype needs no blank after it.
        if (name !== "<!doctype" && !/[\s/>]/.test(ch)) return false;
        [inside, quote] = ["tag", ""];
        if (ch === ">") over();
        return true;
      }
      name += ch.toLowerCase();
      if (name === "<!--") [inside, dashes] = ["comment", 2];
      else return LEADS.some((l) => l.startsWith(name));
    } else if (inside === "comment") {
      if (ch === ">" && dashes >= 2) over();
      dashes = ch === "-" ? dashes + 1 : 0;
    } else if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === ">") over();
    else if ((ch === '"' || ch === "'") && name !== "<!doctype") quote = ch;
    return true;
  };
  return {
    feed: (b: Buffer): boolean => {
      for (const n of b) if (!byte(String.fromCharCode(n))) return false;
      return at < MAX_LEAD;
    },
    end: () => end,
  };
}

/** Puts text at the start of a page's head as it passes. Nothing else waits: once it is in, every part goes straight on. */
export function putFirst(text: string): Transform {
  const lead = leadReader();
  let held: Buffer[] | null = [];
  const place = (parts: Buffer[]): Buffer => {
    const b = Buffer.concat(parts);
    return Buffer.concat([b.subarray(0, lead.end()), Buffer.from(text), b.subarray(lead.end())]);
  };
  return new Transform({
    transform(chunk: Buffer, _enc, done) {
      if (!held) return done(null, chunk);
      held.push(chunk);
      if (lead.feed(chunk)) return done();
      const out = place(held);
      held = null;
      done(null, out);
    },
    flush(done) {
      done(null, held?.length ? place(held) : undefined);
    },
  });
}

/** What opens a compressed page, or null when this encoding cannot be opened here. */
function opener(encoding: string): Duplex | "plain" | null {
  switch (encoding.trim().toLowerCase()) {
    case "":
    case "identity":
      return "plain";
    case "gzip":
    case "x-gzip":
      return zlib.createGunzip({ flush: zlib.constants.Z_SYNC_FLUSH });
    case "deflate":
      return zlib.createInflate({ flush: zlib.constants.Z_SYNC_FLUSH });
    case "br":
      return zlib.createBrotliDecompress({ flush: zlib.constants.BROTLI_OPERATION_FLUSH });
    default:
      return null;
  }
}

/** A page, whole, in a text the script can be written in. */
const isPage = (req: IncomingMessage, r: IncomingMessage, h: IncomingHttpHeaders): boolean => {
  const type = (h["content-type"] ?? "").toLowerCase();
  if (!/^\s*text\/html\b/.test(type) || /charset\s*=\s*["']?utf-?(16|32)/.test(type)) return false;
  return req.method !== "HEAD" && ![204, 206, 304].includes(r.statusCode ?? 0) && !/^\s*attachment/i.test(h["content-disposition"] ?? "");
};

/** Answers Plania's frame. h: the app's headers as the proxy already has them. */
export function framedAnswer(req: IncomingMessage, r: IncomingMessage, h: IncomingHttpHeaders, res: ServerResponse, origins: string[]): void {
  const out: OutgoingHttpHeaders = { ...h };
  delete out["x-frame-options"];
  const { csp, nonce } = framedPolicy([h["content-security-policy"] ?? []].flat().join(", "), origins);
  out["content-security-policy"] = csp;
  const open = isPage(req, r, h) ? opener(h["content-encoding"] ?? "") : null;
  if (!open) {
    res.writeHead(r.statusCode ?? 502, out);
    r.pipe(res);
    return;
  }
  // The page is no longer the bytes these described; and a kept copy would carry a script with an old key.
  for (const k of ["content-length", "content-encoding", "etag", "last-modified", "content-md5", "digest", "content-digest", "repr-digest"]) delete out[k];
  out["cache-control"] = "no-store";
  res.writeHead(r.statusCode ?? 502, out);
  const script = putFirst(`<script${nonce ? ` nonce="${nonce.replace(/"/g, "&quot;")}"` : ""}>${overlayScript(origins)}</script>`);
  // A page cut halfway ends the answer where it was cut.
  if (open === "plain") pipeline(r, script, res, () => undefined);
  else pipeline(r, open, script, res, () => undefined);
}
