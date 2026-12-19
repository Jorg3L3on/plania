// Local AI base (src/ai/, src/jobs/local-ai.ts). Pure, no database and no network: every call to Ollama is a fake fetch.
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { z } from "zod";
import { LocalAiError, assertLocalUrl, chatBody, chatJson, type Fetch } from "../src/ai/client.js";
import { MODEL_FOR, localAiSettings, parseNight, pausedFile } from "../src/ai/config.js";
import { checkLocalAi, inNightWindow, minutesInZone } from "../src/ai/status.js";
import { lastLocalAi, localAiForScreen, localAiJob, recordLocalAi, resetLocalAi } from "../src/jobs/local-ai.js";
import { JOBS } from "../src/jobs/index.js";

type Call = { url: string; init?: RequestInit };

function fakeFetch(answer: (url: string) => Response | Promise<Response>): { fetch: Fetch; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    fetch: async (input, init) => {
      calls.push({ url: String(input), init });
      return answer(String(input));
    },
  };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const Tags = z.object({ area: z.enum(["pantalla", "servidor", "datos", "diseno", "otra"]), tamano: z.enum(["chico", "mediano", "grande"]) });
const NOW = new Date("2026-12-19T09:00:00Z"); // 03:00 in America/Mexico_City
const ON = { PLANIA_LOCAL_AI: "1", PLANIA_TZ: "America/Mexico_City" };

describe("local AI client", () => {
  test("only accepts this machine", () => {
    for (const ok of ["http://127.0.0.1:11434", "http://localhost:11434", "http://[::1]:11434", "http://LOCALHOST:11434"]) assertLocalUrl(ok);
    for (const bad of ["http://192.168.1.20:11434", "http://mac-mini.tailnet.ts.net:11434", "https://api.example.com", "file:///etc/passwd", "ftp://localhost", "nope", "http://127.0.0.1.example.com"]) {
      assert.throws(() => assertLocalUrl(bad), (e: unknown) => e instanceof LocalAiError && e.code === "NOT_LOCAL", bad);
    }
  });

  test("a remote URL is refused before any request", async () => {
    const f = fakeFetch(() => json({}));
    await assert.rejects(chatJson({ model: "m", messages: [], schema: Tags, url: "http://10.0.0.5:11434", fetch: f.fetch }), { code: "NOT_LOCAL" });
    assert.equal(f.calls.length, 0);
  });

  test("the request: no stream, keep_alive 2m, temperature 0, the schema in format, no redirects", async () => {
    const f = fakeFetch(() => json({ message: { content: '{"area":"pantalla","tamano":"chico"}' } }));
    const out = await chatJson({ model: MODEL_FOR.tags, messages: [{ role: "user", content: "modo oscuro" }], schema: Tags, fetch: f.fetch });
    assert.deepEqual(out, { area: "pantalla", tamano: "chico" });
    const [call] = f.calls;
    assert.equal(f.calls.length, 1);
    assert.ok(call);
    assert.equal(call.url, "http://127.0.0.1:11434/api/chat");
    assert.equal(call.init?.redirect, "error");
    assert.equal(typeof call.init?.body, "string");
    const body = JSON.parse(call.init?.body as string);
    assert.equal(body.model, "qwen3.5:9b");
    assert.equal(body.stream, false);
    assert.equal(body.keep_alive, "2m");
    assert.deepEqual(body.options, { temperature: 0 });
    assert.equal(body.format.type, "object");
    assert.deepEqual(body.format.properties.area.enum, ["pantalla", "servidor", "datos", "diseno", "otra"]);
    assert.deepEqual(new Set(body.format.required), new Set(["area", "tamano"]));
  });

  test("chatBody matches what is sent", () => {
    assert.deepEqual(Object.keys(chatBody("m", [], Tags)).sort((x, y) => x.localeCompare(y)), ["format", "keep_alive", "messages", "model", "options", "stream"]);
  });

  test("bad answers are errors with a code, never saved", async () => {
    const cases: [Response, string][] = [
      [json({ error: "model not found" }, 404), "HTTP"],
      [json({ message: {} }), "BAD_JSON"],
      [json({ message: { content: "Claro, aquí tienes" } }), "BAD_JSON"],
      [json({ message: { content: '{"area":"cocina","tamano":"chico"}' } }), "SCHEMA"],
      [new Response("not json", { status: 200 }), "BAD_JSON"],
    ];
    for (const [res, code] of cases) {
      const f = fakeFetch(() => res);
      await assert.rejects(chatJson({ model: "m", messages: [], schema: Tags, fetch: f.fetch }), { code });
    }
  });

  test("every job has a model", () => {
    assert.deepEqual(Object.keys(MODEL_FOR).sort((x, y) => x.localeCompare(y)), ["release_notes", "summary", "tags"]);
    for (const m of Object.values(MODEL_FOR)) assert.match(m, /\S+:\S+/);
  });
});

describe("local AI settings", () => {
  test("off unless PLANIA_LOCAL_AI=1", () => {
    assert.equal(localAiSettings({}).enabled, false);
    assert.equal(localAiSettings({ PLANIA_LOCAL_AI: "0" }).enabled, false);
    assert.equal(localAiSettings({ PLANIA_LOCAL_AI: "true" }).enabled, false);
    assert.equal(localAiSettings({ PLANIA_LOCAL_AI: " 1 " }).enabled, true);
    assert.equal(localAiSettings({}).url, "http://127.0.0.1:11434");
  });

  test("night start: HH:MM, default 03:00", () => {
    assert.equal(parseNight(undefined), 180);
    assert.equal(parseNight("02:30"), 150);
    assert.equal(parseNight("23:59"), 1439);
    assert.equal(parseNight("25:00"), 180);
    assert.equal(parseNight("tres"), 180);
  });

  test("the pause file is ~/.ai-paused", () => {
    assert.equal(pausedFile("/Users/x"), "/Users/x/.ai-paused");
  });
});

describe("night window", () => {
  test("counted in the zone, an hour from its start, across midnight too", () => {
    const tz = "America/Mexico_City";
    assert.equal(minutesInZone(NOW, tz), 180);
    assert.equal(inNightWindow(NOW, tz, 180), true);
    assert.equal(inNightWindow(new Date("2026-12-19T09:59:00Z"), tz, 180), true);
    assert.equal(inNightWindow(new Date("2026-12-19T10:00:00Z"), tz, 180), false);
    assert.equal(inNightWindow(new Date("2026-12-19T08:59:00Z"), tz, 180), false);
    // 23:30 start: 00:10 the next day is inside.
    assert.equal(inNightWindow(new Date("2026-12-19T06:10:00Z"), tz, 23 * 60 + 30), true);
  });
});

describe("may a job load a model?", () => {
  const up = () => fakeFetch((url) => (url.endsWith("/api/version") ? json({ version: "0.40.23" }) : json({}, 500)));

  test("switched off: no request at all", async () => {
    const f = up();
    const s = await checkLocalAi(NOW, { env: {}, fetch: f.fetch, exists: () => false });
    assert.deepEqual([s.state, s.reason], ["off", "disabled"]);
    assert.equal(f.calls.length, 0);
  });

  test("paused by ~/.ai-paused: no request at all", async () => {
    const f = up();
    const seen: string[] = [];
    const s = await checkLocalAi(NOW, { env: ON, fetch: f.fetch, pausedPath: "/h/.ai-paused", exists: (p) => (seen.push(p), true) });
    assert.deepEqual([s.state, s.reason], ["paused", "paused"]);
    assert.deepEqual(seen, ["/h/.ai-paused"]);
    assert.equal(f.calls.length, 0);
  });

  test("ready: only /api/version is asked, which loads no model", async () => {
    const f = up();
    const s = await checkLocalAi(NOW, { env: ON, fetch: f.fetch, exists: () => false });
    assert.deepEqual([s.state, s.reason, s.night], ["ready", null, true]);
    assert.deepEqual(f.calls.map((c) => c.url), ["http://127.0.0.1:11434/api/version"]);
    const [call] = f.calls;
    assert.equal(call?.init?.redirect, "error");
    assert.ok(call?.init?.signal, "the version check has a timeout");
  });

  test("Ollama down, slow, failing or not on this machine: off, without throwing", async () => {
    const down = fakeFetch(() => Promise.reject(new TypeError("fetch failed")));
    assert.equal((await checkLocalAi(NOW, { env: ON, fetch: down.fetch, exists: () => false })).reason, "unreachable");
    const failing = fakeFetch(() => json({}, 500));
    assert.equal((await checkLocalAi(NOW, { env: ON, fetch: failing.fetch, exists: () => false })).reason, "unreachable");
    const slow: Fetch = (_u, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true }));
    const s = await checkLocalAi(NOW, { env: ON, fetch: slow, exists: () => false, versionTimeoutMs: 20 });
    assert.deepEqual([s.state, s.reason], ["off", "unreachable"]);
    const remote = up();
    const r = await checkLocalAi(NOW, { env: { ...ON, PLANIA_LOCAL_AI_URL: "http://192.168.1.9:11434" }, fetch: remote.fetch, exists: () => false });
    assert.equal(r.reason, "unreachable");
    assert.equal(remote.calls.length, 0);
  });
});

describe("the local-ai job", () => {
  afterEach(() => resetLocalAi());

  test("is a job every 10 minutes", () => {
    assert.ok(JOBS.includes(localAiJob));
    assert.equal(localAiJob.name, "local-ai");
    assert.equal(localAiJob.intervalMs, 10 * 60_000);
  });

  test("records the state and reports only a change", async () => {
    const deps = { env: ON, fetch: fakeFetch(() => json({ version: "x" })).fetch, exists: () => false };
    assert.deepEqual(await recordLocalAi(NOW, deps), { ready: 1 });
    assert.deepEqual(await recordLocalAi(NOW, deps), {});
    assert.deepEqual(await recordLocalAi(NOW, { ...deps, exists: () => true }), { paused_paused: 1 });
    assert.equal(lastLocalAi()?.state, "paused");
  });

  test("the screen reuses a fresh check and checks again when it is stale", async () => {
    const f = fakeFetch(() => json({ version: "x" }));
    const deps = { env: ON, fetch: f.fetch, exists: () => false };
    const first = await localAiForScreen(NOW, deps);
    const again = await localAiForScreen(new Date(NOW.getTime() + 60_000), deps);
    assert.equal(again, first);
    assert.equal(f.calls.length, 1);
    await localAiForScreen(new Date(NOW.getTime() + 60 * 60_000), deps);
    assert.equal(f.calls.length, 2);
  });
});
