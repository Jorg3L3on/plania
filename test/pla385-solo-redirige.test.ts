// PLA-385: a skeleton on screen is a page still loading, and a page with a value in its address whose code only sends
// people elsewhere is opened once with a made-up value: it ends as a redirect, never as a screen that needs test data.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import vm from "node:vm";
import type pg from "pg";
import type { CaptureInput } from "../src/captures/run.js";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const { LOADING_SCRIPT } = await import("../src/captures/loading.js");
const { onlyRedirects } = await import("../src/screen/map/read/redirect-only.js");
const { mapRead, saveMap } = await import("../src/screen/map/store.js");
const F = await import("../src/screen/map/fotos.js");

test("PLA-385: a skeleton on screen is loading; a hidden or off-screen one is not", () => {
  const loading = (top: number, shown: boolean) => {
    const el = { getBoundingClientRect: () => ({ width: 100, height: 40, top, bottom: top + 40, left: 0, right: 100 }), checkVisibility: () => shown };
    const document = { body: {}, getAnimations: () => [], querySelectorAll: (s: string) => (s.split(", ").includes('[data-slot="skeleton"]') ? [el] : []), createTreeWalker: () => ({ nextNode: () => false }) };
    return vm.runInNewContext(LOADING_SCRIPT, { document, NodeFilter: { SHOW_COMMENT: 128 }, innerHeight: 900, innerWidth: 1440 });
  };
  assert.equal(loading(0, true), true);
  assert.equal(loading(0, false), false);
  assert.equal(loading(2000, true), false);
});

const IMPORT = 'import { redirect, notFound } from "next/navigation";\n';
const RETIRED = `${IMPORT}export default async function Old({ searchParams }: { searchParams: Promise<{ a?: string }> }) {\n  const q = await searchParams;\n  for (const k of Object.keys(q)) { if (!k) continue; }\n  redirect(\`/lista?a=\${q.a}\`);\n}\n`;

test("PLA-385: a page that does nothing but redirect, however it is written", () => {
  assert.equal(onlyRedirects("page.tsx", RETIRED), true);
  assert.equal(onlyRedirects("page.tsx", `${IMPORT}const Old = () => redirect("/lista");\nexport default Old;`), true);
  assert.equal(onlyRedirects("page.tsx", `import { permanentRedirect as go } from "next/navigation";\nexport default function Old() { return go("/lista"); }`), true);
});

test("PLA-385: a page that may do anything else is not one", () => {
  const no = (body: string, head = IMPORT) => assert.equal(onlyRedirects("page.tsx", `${head}export default async function P({ x }: { x: boolean }) { ${body} }`), false, body);
  no("if (!x) redirect('/lista'); return <main>Ficha</main>;");
  no("if (!x) redirect('/lista');");
  no("if (!x) notFound(); redirect('/lista');");
  no("if (!x) return null; redirect('/lista');");
  no("redirect('/lista');", 'import { redirect } from "./mine";\n');
  no("redirect('/lista'", IMPORT);
  assert.equal(onlyRedirects("page.tsx", `${IMPORT}export function helper() { redirect("/lista"); }`), false, "no page in the file");
});

test("PLA-385: a made-up address keeps the fixed words and drops the groups", () => {
  assert.equal(F.madeUpPath("/ajustes/(x)/plantillas/[id]/editar"), "/ajustes/plantillas/1/editar");
  assert.equal(F.madeUpPath("/tareas/[[...slug]]"), "/tareas/1");
  assert.equal(F.madeUpPath("/c/:id"), "/c/1");
});

describe("PLA-385: a photo pass", () => {
  let raw: pg.Client;
  let handle: ReturnType<typeof makeDb>;
  let projectId: string;
  let checkout: string;
  before(async () => {
    raw = await resetTestDb();
    handle = makeDb();
    const { rows } = await raw.query("insert into projects (slug, title, key_prefix) values ('tienda', 'Tienda', 'TND') returning id");
    projectId = rows[0].id;
    checkout = mkdtempSync(path.join(tmpdir(), "pla385-"));
    const put = (f: string, text: string) => (mkdirSync(path.dirname(path.join(checkout, f)), { recursive: true }), writeFileSync(path.join(checkout, f), text));
    put("app/lista/[id]/editar/page.tsx", RETIRED);
    put("app/lista/[id]/page.tsx", `${IMPORT}export default function P({ x }: { x: boolean }) { if (!x) redirect("/lista"); return <main>Ficha</main>; }`);
  });
  after(async () => {
    F.resetFotos();
    rmSync(checkout, { recursive: true, force: true });
    await handle.close();
    await raw.end();
  });

  test("the retired screen is opened once and ends as a redirect; the one that draws is still searched for", async () => {
    const screen = (route: string) => ({ route, file: `app${route}/page.tsx`, part: "lista", files: [] });
    await saveMap(handle.db, projectId, {
      status: "ok",
      parts: [{ key: "lista", name: "Lista", place: "barra", menuOrder: 0 }],
      screens: [screen("/lista"), screen("/lista/[id]"), screen("/lista/[id]/editar")],
    });
    const asked: string[] = [];
    F.setFotosDeps({
      live: () => ({ checkout, base_url: "http://localhost:4100", env: {}, branch: "main" }),
      capture: async (_db, input: CaptureInput) => {
        const stills = [];
        for (const v of input.views!) {
          asked.push(v.path);
          const away = v.path.endsWith("/editar");
          const url = `http://localhost:4100${away ? "/lista" : v.path}`;
          await raw.query(
            `insert into capture_stills (project_id, run_id, page_key, page_label, path, viewport, width, status, error, file, url, side, actor, taken_at)
             values ($1, gen_random_uuid(), $2, 'x', $3, 'desktop', 1440, $4, $5, $6, $7, null, '{"agent":"plania"}', now())`,
            [projectId, v.key, v.path, away ? "error" : "ok", away ? "Foto equivocada" : null, away ? null : `${"a".repeat(64)}.png`, url],
          );
          stills.push({ page: v.key, viewport: "desktop", status: away ? "error" : "ok", id: v.key, url, ...(away ? { wrong: true, error: "Foto equivocada" } : {}) });
        }
        return { run_id: "r", project: "tienda", task_key: null, commit: null, branch: "main", base_url: "", ok: 1, failed: 1, stills } as never;
      },
    });
    assert.ok((await F.takeMapPhotos(handle.db, "tienda")).ok);
    await F.fotosSettled("tienda");
    const done = F.fotosOf("tienda")!;
    assert.equal(done.state, "done", String(done.error));
    assert.deepEqual(asked.sort(), ["/lista", "/lista/1/editar"]);
    assert.equal(done.taken, 1);
    assert.equal(done.redirected, 1);
    assert.equal(done.failed, 0);
    assert.deepEqual(done.needExample, ["/lista/[id]"]);
    const { read } = (await mapRead(handle.db, "tienda"))!;
    assert.deepEqual(read!.redirects, { "/lista/[id]/editar": "/lista" });
    const { rows } = await raw.query("select scope from tasks where project_id = $1", [projectId]);
    assert.equal(rows.length, 1);
    assert.ok(rows[0].scope.includes("`/lista/[id]`") && !rows[0].scope.includes("editar"));

    // The next pass does not ask for it again.
    asked.length = 0;
    assert.ok((await F.takeMapPhotos(handle.db, "tienda")).ok);
    await F.fotosSettled("tienda");
    assert.ok(!asked.some((p) => p.endsWith("/editar")), asked.join(" "));
  });
});
