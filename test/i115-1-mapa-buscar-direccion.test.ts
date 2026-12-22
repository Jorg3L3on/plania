// PLA-I115-1: a Mapa photo pass finds the real address of a screen whose route has a value by itself: it opens the
// pages that lead there, takes the first link that fits, and photographs it, in rounds. Nothing asks the owner.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";
import type { CaptureInput, CaptureSummary } from "../src/captures/run.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const { saveMap } = await import("../src/screen/map/store.js");
const { SAMPLE_MAP } = await import("../src/screen/map/sample.js");
const F = await import("../src/screen/map/fotos.js");

test("I115-1: the pages that lead to a route, and the first link that fits it", () => {
  const all = ["/", "/quinielas", "/quinielas/[c]", "/quinielas/[c]/boleta", "/quinielas/grupo/[id]", "/retos/[id]"];
  assert.deepEqual(F.sourcesOf("/quinielas/[c]", all, []), ["/quinielas"], "its parent screen");
  assert.deepEqual(F.sourcesOf("/quinielas/[c]/boleta", all, [{ from: "/", to: "/quinielas/[c]/boleta" }]), ["/", "/quinielas/[c]"]);
  assert.deepEqual(F.sourcesOf("/retos/[id]", all, []), ["/"], "the nearest ancestor that is a screen");
  const fixed = new Set(["/quinielas/nueva"]);
  assert.equal(F.addressFrom("/quinielas/[c]", ["/", "/quinielas/nueva", "/quinielas/oscar-2027/", "/quinielas/globos"], fixed), "/quinielas/oscar-2027");
  assert.equal(F.addressFrom("/quinielas/grupo/[id]", ["/quinielas/oscar-2027"], fixed), null);
});

describe("I115-1: a pass that follows links", () => {
  let raw: pg.Client;
  let handle: ReturnType<typeof makeDb>;
  before(async () => {
    raw = await resetTestDb();
  });
  after(async () => {
    F.resetFotos();
    await handle?.close();
    await raw.end();
  });
  beforeEach(async () => {
    F.resetFotos();
    await handle?.close();
    await raw.end();
    raw = await resetTestDb();
    handle = makeDb();
    const { rows } = await raw.query("insert into projects (slug, title, key_prefix) values ('tienda', 'Tienda', 'TND') returning id");
    await saveMap(handle.db, rows[0].id, SAMPLE_MAP);
  });
  const copy = { checkout: "/tmp/copia", base_url: "http://localhost:4100", env: {}, branch: "main" };
  /** A capture whose pages link where `links` says (by the path asked). */
  const capturing = (links: Record<string, string[]>, asked: CaptureInput[], held?: Promise<void>) => async (_db: unknown, input: CaptureInput): Promise<CaptureSummary> => {
    asked.push(input);
    await held;
    const stills = input.views!.map((v) => ({ page: v.key, viewport: "desktop", status: "ok" as const, id: v.key, ...(links[v.path] ? { links: links[v.path] } : {}) }));
    return { run_id: "r", project: "tienda", task_key: null, commit: null, branch: "main", base_url: copy.base_url, ok: stills.length, failed: 0, stills };
  };

  test("a value route is photographed at the address a page links to, and the next one in the chain after it", async () => {
    const asked: CaptureInput[] = [];
    let release!: () => void;
    const held = new Promise<void>((res) => (release = res));
    F.setFotosDeps({ live: () => copy, capture: capturing({ "/": ["/cesta", "/producto/7"], "/producto/7": ["/producto/7/opiniones", "/cesta"] }, asked, held) });
    const r = await F.takeMapPhotos(handle.db, "tienda");
    assert.ok(r.ok);
    assert.deepEqual(r.fotos.needExample, []);
    assert.deepEqual([...r.fotos.searching!].sort(), ["/producto/[id]", "/producto/[id]/opiniones"]);
    release();
    await F.fotosSettled("tienda");
    assert.equal(asked.length, 3, "three rounds: the fixed screens, then the product, then its reviews");
    assert.deepEqual(asked[1]!.views!.map((v) => [v.label, v.path]), [["/producto/[id]", "/producto/7"]]);
    assert.deepEqual(asked[2]!.views!.map((v) => [v.label, v.path]), [["/producto/[id]/opiniones", "/producto/7/opiniones"]]);
    const done = F.fotosOf("tienda")!;
    assert.equal(done.state, "done");
    assert.equal(done.taken, 9);
    assert.equal(done.total, 9);
    assert.deepEqual(done.needExample, []);
    assert.deepEqual(done.searching, []);
  });

  test("pages opened only for their links do not count; a route no page leads to ends needing an address, not failed", async () => {
    const asked: CaptureInput[] = [];
    F.setFotosDeps({ live: () => copy, capture: capturing({ "/buscar": ["/producto/3"] }, asked) });
    const r = await F.takeMapPhotos(handle.db, "tienda", { routes: ["/producto/[id]", "/producto/[id]/opiniones"] });
    assert.ok(r.ok);
    await F.fotosSettled("tienda");
    // Round 1 opens the two pages that link to products, round 2 the product (which links to no reviews).
    assert.deepEqual(asked[0]!.views!.map((v) => v.path).sort(), ["/", "/buscar"]);
    assert.deepEqual(asked[1]!.views!.map((v) => v.path), ["/producto/3"]);
    assert.equal(asked.length, 2);
    const done = F.fotosOf("tienda")!;
    assert.equal(done.taken, 1, "only the product counts");
    assert.equal(done.failed, 0);
    assert.deepEqual(done.needExample, ["/producto/[id]/opiniones"]);
  });

  // PLA-386: the copy is reseeded on each start, so a record seen in an earlier one may have another number now.
  const seen = (path: string, ago = 1) =>
    raw.query(
      `insert into capture_stills (project_id, run_id, page_key, page_label, path, viewport, width, status, file, side, actor, taken_at)
       select id, gen_random_uuid(), 'x', 'x', $1, 'desktop', 1440, 'ok', $2, null, '{"agent":"plania"}', now() - make_interval(hours => $3) from projects`,
      [path, `${"a".repeat(64)}.png`, ago],
    );
  const pass = async (links: Record<string, string[]>, ask?: Parameters<typeof F.takeMapPhotos>[2]) => {
    const asked: CaptureInput[] = [];
    F.setFotosDeps({ live: () => copy, capture: capturing(links, asked) });
    assert.ok((await F.takeMapPhotos(handle.db, "tienda", ask)).ok);
    await F.fotosSettled("tienda");
    return { rounds: asked.map((a) => a.views!.map((v) => v.path).sort()), done: F.fotosOf("tienda")! };
  };
  const REVIEWS = "/producto/[id]/opiniones";

  test("PLA-386: a link in the copy that is up wins over a remembered address", async () => {
    await seen("/producto/340");
    const { rounds, done } = await pass({ "/buscar": ["/producto/342"] }, { routes: ["/producto/[id]"] });
    assert.deepEqual(rounds, [["/", "/buscar"], ["/producto/342"]]);
    assert.equal(done.taken, 1);
  });

  test("PLA-386: a page opened only for its links is looked up too, and a good photo is never risked at an old address", async () => {
    await seen("/producto/340");
    const linked = await pass({ "/": ["/producto/342"], "/producto/342": ["/producto/342/opiniones"] }, { routes: [REVIEWS] });
    assert.deepEqual(linked.rounds, [["/", "/buscar"], ["/producto/342"], ["/producto/342/opiniones"]]);
    assert.equal(linked.done.taken, 1, "the product was opened for its links only");
    assert.equal(linked.done.total, 1);
    F.resetFotos();
    const alone = await pass({}, { routes: [REVIEWS] });
    assert.deepEqual(alone.rounds, [["/", "/buscar"]], "/producto/340 is not opened");
    assert.deepEqual(alone.done.needExample, [REVIEWS]);
    assert.deepEqual(alone.done.searching, []);
  });

  test("PLA-386: with no link, the newest remembered address; the screens that lead to others go first", async () => {
    await seen("/producto/9", 5);
    await seen("/producto/12", 1);
    await seen("/producto/9/opiniones", 5);
    const { rounds, done } = await pass({ "/producto/12": ["/producto/12/opiniones"] }, { routes: ["/producto/[id]", REVIEWS] });
    assert.deepEqual(rounds, [["/", "/buscar"], ["/producto/12"], ["/producto/12/opiniones"]]);
    assert.equal(done.taken, 2);
    assert.equal(done.total, 2);
    assert.deepEqual(done.needExample, []);
  });

  test("PLA-386: an address typed by hand is used as it is", async () => {
    await seen("/producto/340");
    const { rounds } = await pass({ "/": ["/producto/342"] }, { route: "/producto/[id]", path: "/producto/7" });
    assert.deepEqual(rounds, [["/producto/7"]]);
  });
});
