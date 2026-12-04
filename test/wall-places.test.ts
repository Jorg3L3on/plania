// PLA-257: the real check wall (srt, macOS) with two fake Plania installs on one machine. The second server's wall
// must refuse the first install's checkout and .env, and Plania's own folder that holds the scenarios, while the
// verifier's own scenarios folder and the copy it checks stay readable.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { defaultCheckRun } from "../src/world/checks.js";
import { wallCommand } from "../src/world/wall.js";
import { needs } from "./platform.js";

test("PLA-257: a walled check of one install is refused another install's checkout and .env", { skip: needs({ platforms: ["darwin"] }) }, async () => {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), "pla257-")));
  try {
    const first = path.join(base, "plania-first");
    const second = path.join(base, "plania-second");
    const dotPlania = path.join(base, "home", ".plania");
    const root = path.join(dotPlania, "scenarios");
    const copy = path.join(base, "wt", "tienda", "_entrega");
    for (const d of [first, second, path.join(root, "tienda"), path.join(dotPlania, "capture"), copy]) mkdirSync(d, { recursive: true });
    writeFileSync(path.join(first, ".env"), "SECRET=first\n");
    writeFileSync(path.join(dotPlania, "capture", "helper"), "x\n");
    writeFileSync(path.join(root, "tienda", "escenario.md"), "own\n");
    writeFileSync(path.join(copy, "page.html"), "copy\n");
    const read = async (others: string[]) => {
      const scratch = path.join(base, `scratch-${others.length}`);
      mkdirSync(scratch, { recursive: true });
      const w = wallCommand({ slug: "tienda", root, checkout: second, worktree: copy, scratch, worktreesRoot: path.join(base, "wt"), others });
      assert.ok(w, "srt is installed with the dependencies");
      const probe = (label: string, file: string) => `if cat ${JSON.stringify(file)} >/dev/null 2>&1; then echo ${label}=read; else echo ${label}=refused; fi`;
      const script = [
        probe("first_env", path.join(first, ".env")),
        probe("capture", path.join(dotPlania, "capture", "helper")),
        probe("own", path.join(root, "tienda", "escenario.md")),
        probe("copy", path.join(copy, "page.html")),
      ].join("\n");
      const r = await defaultCheckRun(w!, { cwd: scratch, env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" }, stdin: script, timeoutMs: 30_000 });
      return Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("=")));
    };
    // Before PLA-257 (no other places): the first install's .env was readable.
    assert.deepEqual(await read([]), { first_env: "read", capture: "read", own: "read", copy: "read" });
    assert.deepEqual(await read([first, dotPlania]), { first_env: "refused", capture: "refused", own: "read", copy: "read" });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
