// La máquina's live servers on Proyectos (ui/src/lib/home.ts). Pure, no database.
import assert from "node:assert/strict";
import { test } from "node:test";
import { liveServersOf } from "../ui/src/lib/home.js";

const NOW = new Date("2026-10-11T05:02:00Z").getTime();

const server = (port: number, project: string | null = "zigzag") =>
  ({ kind: "server", state: "live", project, repo: project, locator: `port:${port}`, details: { port }, first_seen_at: "2026-10-10T20:00:00Z" }) as const;

test("servers en uso, by owner then port, with how long they have been up", () => {
  const list = liveServersOf([server(3074), server(3069), { ...server(5173, "filmia"), state: "gone" }, server(3737, null)], NOW);
  assert.deepEqual(list.map((s) => [s.port, s.owner, s.up]), [[":3737", "sistema", "9 h"], [":3069", "zigzag", "9 h"], [":3074", "zigzag", "9 h"]]);
});
