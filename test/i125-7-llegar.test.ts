// PLA-I125-7: an address that names a card (?decision=<id>) ends on that card once every card has its final size. Seen
// in the real screen: this checkout's interface built to a scratch folder, served by the app over made-up rows, opened
// in the camera's browser. «Cómo revisas» is answered late on purpose: until it is, each review is a short line, and it
// grows to three times that afterwards, which is what left the owner on another card.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { serve, type ServerType } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import type pg from "pg";
import { chromium, type Browser, type Page } from "playwright-core";
import { build } from "vite";
import { cameraBrowser } from "../src/captures/camara/navegador.js";
import { resetTestDb, useTestEnv } from "./helpers.js";
import { tarjeta } from "./tarjeta-fixture.js";

useTestEnv();
const ROOT = path.resolve(import.meta.dirname, "..");
const TMP = mkdtempSync(path.join(tmpdir(), "plania-i125-7-llegar-"));
process.env.PLANIA_CAPTURES_DIR = path.join(TMP, "stills");
const UI = path.join(TMP, "ui");
const { makeDb } = await import("../src/db/client.js");
const { app } = await import("../src/app.js");
const { SESSION_COOKIE, createSession, pageKey, viewKey } = await import("../src/auth/session.js");
const browser = cameraBrowser();
const LATE_MS = 600;

type Ini = Awaited<ReturnType<typeof tarjeta>>;
let raw: pg.Client;
let close: () => Promise<void>;
let server: ServerType;
let chrome: Browser;
let url = "";
/** As the page lists them, the newest first. */
const inis: Ini[] = [];

describe("a link to a card ends on that card", { skip: browser ? false : "no browser on this machine (pnpm camera:install)" }, () => {
  before(async () => {
    await build({ configFile: path.join(ROOT, "vite.config.ts"), logLevel: "error", build: { outDir: UI, emptyOutDir: true } });
    raw = await resetTestDb();
    await raw.query(`insert into projects (slug, title, key_prefix, runs_paused, settings) values ('cine', 'Cine', 'CIN', false, '{"github":{"repo":"acme/cine"},"qa":{"enabled":false}}')`);
    const made = makeDb();
    close = made.close;
    for (const title of ["La primera", "La segunda", "La tercera", "La cuarta", "La quinta"]) inis.unshift(await tarjeta(raw, made.db, "cine", title));
    const site = new Hono();
    site.use("/api/screen/review", async (_c, next) => {
      await new Promise((r) => setTimeout(r, LATE_MS));
      await next();
    });
    site.route("/", app);
    site.use("*", serveStatic({ root: path.relative(process.cwd(), UI) }));
    site.get("*", (c) => (c.req.path.startsWith("/api/") ? c.notFound() : c.html(readFileSync(path.join(UI, "index.html"), "utf8"))));
    await new Promise<void>((up) => (server = serve({ fetch: site.fetch, port: 0, hostname: "127.0.0.1" }, () => up())));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    chrome = await chromium.launch({ executablePath: browser! });
  });
  after(async () => {
    await chrome?.close();
    server?.close();
    await close?.();
    await raw?.end();
    rmSync(TMP, { recursive: true, force: true });
  });

  const open = async (w: number, h: number, to: string): Promise<Page> => {
    const c = await chrome.newContext({ viewport: { width: w, height: h }, serviceWorkers: "block" });
    const session = createSession();
    await c.addCookies([{ name: SESSION_COOKIE, value: session, url }]);
    await c.addInitScript(`localStorage.setItem("plania.llave", ${JSON.stringify(JSON.stringify({ page: pageKey(session), view: viewKey(session) }))})`);
    const page = await c.newPage();
    await page.goto(url + to);
    // Every card with its content: the address was obeyed before that.
    await page.waitForFunction("(() => { const all = document.querySelectorAll('[data-revision], [data-aqui]'); return all.length > 0 && [...all].every((e) => e.querySelector('.res-filas')); })()");
    await page.evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))");
    return page;
  };
  /** Where the card is: its first lines are on screen with nothing over them, and how much of it is seen. */
  const seen = (page: Page, card: string) =>
    page.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(card)});
      const r = el.getBoundingClientRect();
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + 14);
      return { top: Math.round(r.top), head: !!at && el.contains(at), part: (Math.min(innerHeight, r.bottom) - Math.max(0, r.top)) / Math.min(innerHeight, r.height) };
    })()`) as Promise<{ top: number; head: boolean; part: number }>;
  const onIt = (s: { top: number; head: boolean; part: number }, what: string) => assert.ok(s.head && s.part > 0.7, `${what}: ${JSON.stringify(s)}`);

  for (const [w, h] of [[1440, 900], [390, 844]] as const) {
    for (const [k, which] of [[0, "first"], [2, "middle"], [4, "last"]] as const)
      test(`Te toca at ${w}: the ${which} of five`, async () => {
        const id = inis[k]!.decision;
        const page = await open(w, h, `/te-toca?decision=${id}`);
        onIt(await seen(page, `[data-revision="${id}"]`), which);
        assert.equal(await page.evaluate("document.activeElement?.dataset.revision"), id);
        await page.context().close();
      });
    test(`the initiative's own page at ${w}`, async () => {
      const i = inis[2]!;
      const page = await open(w, h, `/ceo?proyecto=cine&ver=iniciativa:${i.key}&decision=${i.decision}`);
      onIt(await seen(page, `[data-aqui="${i.decision}"]`), "initiative");
      await page.context().close();
    });
  }

  test("once the owner moves the page it is theirs: what grows later does not bring it back", async () => {
    const id = inis[4]!.decision;
    const page = await open(1440, 900, `/te-toca?decision=${id}`);
    await page.mouse.move(700, 500);
    await page.mouse.wheel(0, -900);
    await page.waitForTimeout(300);
    const top = async () => (await seen(page, `[data-revision="${id}"]`)).top;
    const moved = await top();
    assert.ok(moved > 300, `the wheel moved it: ${moved}`);
    await page.evaluate(`document.querySelector('[data-revision="${id}"]').style.paddingBottom = "300px"`);
    await page.waitForTimeout(200);
    assert.equal(await top(), moved);
    await page.context().close();
  });

  test("a screen reader or a find in the page scrolls with none of those: it is theirs all the same", async () => {
    const id = inis[4]!.decision;
    const page = await open(1440, 900, `/te-toca?decision=${id}`);
    const card = `document.querySelector('[data-revision="${id}"]')`;
    await page.evaluate(`(() => { let n = ${card}.parentElement; while (n && !(n.scrollTop > 0)) n = n.parentElement; (n ?? document.scrollingElement).scrollTop -= 700; })()`);
    await page.waitForTimeout(200);
    const top = async () => (await seen(page, `[data-revision="${id}"]`)).top;
    const moved = await top();
    assert.ok(moved > 300, `it moved: ${moved}`);
    await page.evaluate(`${card}.style.paddingBottom = "300px"`);
    await page.waitForTimeout(200);
    assert.equal(await top(), moved);
    await page.context().close();
  });
});
