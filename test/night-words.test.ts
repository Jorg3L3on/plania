// PLA-I86-4 (fork PLA-I3-14) «El turno de noche»: the screen's words and pure shaping (ui/src/lib/turno-noche.ts),
// without a browser: a reason line for every way a mission ends, the power and sleep lines, the share choices, when the
// owner may stop a mission, a mission's lines, the «keep it open and plugged in» line, and no ticket key, branch or the
// forbidden screen words anywhere.
import assert from "node:assert/strict";
import { test } from "node:test";
import { useTestEnv } from "./helpers.js";

useTestEnv();
const noche = await import("../ui/src/lib/turno-noche.js");
const { END_REASONS } = await import("../src/runner/night/missions.js");
const { NOCHE_WORDS, missionLines, powerLine, sleepLines, shareChoices, shareLine, canStop } = noche;
type MissionRead = import("../ui/src/lib/turno-noche.js").MissionRead;

const LANGS = ["es", "en"] as const;
const ALL_REASONS = Object.values(END_REASONS).flat();

const mission = (patch: Partial<MissionRead> = {}): MissionRead => ({
  id: "m1",
  key: "NOC-1",
  title: "Cobrar con tarjeta",
  state: "working",
  end_reason: null,
  attempts: [],
  budget: { attempts: 3, plan_tokens: 2_000_000 },
  used_tokens: 0,
  next: null,
  card: false,
  ...patch,
});

test("I86-4: every end reason the server writes has a Spanish and an English line", () => {
  assert.ok(ALL_REASONS.length >= 14);
  for (const lang of LANGS) {
    for (const r of ALL_REASONS) {
      const line = NOCHE_WORDS[lang].reasons[r];
      assert.ok(typeof line === "string" && line.length > 5, `${lang}: ${r}`);
    }
    // No line for a reason the server never writes.
    assert.deepEqual(Object.keys(NOCHE_WORDS[lang].reasons).sort(), [...ALL_REASONS].sort(), lang);
  }
  assert.equal(NOCHE_WORDS.es.reasons.battery, "La Mac está con batería; sigue cuando esté conectada.");
  assert.notEqual(NOCHE_WORDS.es.reasons.battery, NOCHE_WORDS.en.reasons.battery);
});

test("I86-4: the power line for AC, battery and unknown, in both languages", () => {
  assert.equal(powerLine("ac", "es"), "Conectada a la corriente");
  assert.equal(powerLine("battery", "es"), "Con batería: esta noche no empieza nada");
  assert.equal(powerLine("unknown", "es"), "No se sabe si está conectada: esta noche no empieza nada");
  assert.equal(powerLine("ac", "en"), "Plugged in");
  assert.equal(powerLine("battery", "en"), "On battery: nothing starts tonight");
  assert.equal(powerLine("unknown", "en"), "Not known whether it is plugged in: nothing starts tonight");
});

test("I86-4: sleep lines read hh:mm on the screen's clock, a sleep and a stop each in its own words", () => {
  const slept = [
    { from: "2026-12-04T05:07:00Z", to: "2026-12-04T05:42:00Z", cause: "sleep" as const },
    { from: "2026-12-04T09:00:00Z", to: "2026-12-04T09:15:00Z", cause: "stopped" as const },
  ];
  assert.deepEqual(sleepLines(slept, "UTC", "es"), [
    "La Mac se durmió de 05:07 a 05:42: la misión siguió al despertar",
    "Plania estuvo detenido de 09:00 a 09:15: la misión siguió al volver",
  ]);
  assert.deepEqual(sleepLines(slept, "America/Mexico_City", "en"), [
    "The Mac slept from 23:07 to 23:42: the mission went on when it woke",
    "Plania was stopped from 03:00 to 03:15: the mission went on when it came back",
  ]);
  assert.deepEqual(sleepLines([], "UTC", "es"), []);
});

test("I86-4: share choices are the presets plus a stored value outside them, in order", () => {
  assert.deepEqual(shareChoices(0), [0, 5, 10, 20]);
  assert.deepEqual(shareChoices(10), [0, 5, 10, 20]);
  assert.deepEqual(shareChoices(15), [0, 5, 10, 15, 20]);
  assert.deepEqual(shareChoices(50), [0, 5, 10, 20, 50]);
});

test("I86-4: the share line: off, unknown, or how much of the share was used", () => {
  const settings = { share_pct: 20, from_hour: 23, to_hour: 7, attempts: 3, plan_tokens: 2_000_000 };
  const budget = { share_pct: 20, used_pct: 3.14159, window: "ok" as const, stop: null };
  assert.equal(shareLine({ settings: { ...settings, share_pct: 0 }, budget }, "es"), NOCHE_WORDS.es.off);
  assert.equal(shareLine({ settings, budget: { ...budget, used_pct: null } }, "es"), NOCHE_WORDS.es.shareUnknown(20));
  assert.equal(shareLine({ settings, budget }, "es"), "Usó 3.1 % de 20 % del plan de la semana");
  assert.equal(shareLine({ settings, budget }, "en"), "Used 3.1% of 20% of the week's plan");
});

test("I86-4: the owner may stop a mission that waits, works, checks or stopped on its own, never one already ended or his", () => {
  for (const state of ["waiting", "working", "verifying"] as const) assert.equal(canStop({ state, end_reason: null }), true, state);
  for (const r of ["day", "share", "window", "unknown", "held", "battery"]) assert.equal(canStop({ state: "stopped", end_reason: r }), true, r);
  assert.equal(canStop({ state: "stopped", end_reason: "owner" }), false);
  assert.equal(canStop({ state: "stopped", end_reason: "moved_on" }), false);
  assert.equal(canStop({ state: "passed", end_reason: "proven" }), false);
  assert.equal(canStop({ state: "failed", end_reason: "attempts" }), false);
});

test("I86-4: a mission's lines: its state, why it ended, its attempt, what still fails, and its place tonight", () => {
  assert.deepEqual(missionLines(mission({ state: "waiting", next: 2 }), "es"), ["En espera", "Va 2.º esta noche"]);
  assert.deepEqual(
    missionLines(mission({ state: "working", attempts: [{ n: 1, outcome: "failing", failing: ["Veo el recibo"] }, { n: 2, outcome: null, failing: [] }] }), "es"),
    ["Construyendo", "Intento 2 de 3"],
  );
  assert.deepEqual(missionLines(mission({ state: "failed", end_reason: "attempts", attempts: [{ n: 3, outcome: "failing", failing: ["Veo el recibo", "Pago en cuotas"] }] }), "es"), [
    "No lo logró",
    "Se acabaron los intentos.",
    "Intento 3 de 3",
    "Sigue fallando: «Veo el recibo»; «Pago en cuotas»",
  ]);
  assert.deepEqual(missionLines(mission({ state: "passed", end_reason: "proven", attempts: [{ n: 1, outcome: "passed", failing: [] }] }), "en"), ["Passed its tests", "Everything you approved passes its tests.", "Attempt 1 of 3"]);
  assert.deepEqual(missionLines(mission({ state: "stopped", end_reason: "battery", next: 1, attempts: [{ n: 1, outcome: null, failing: [] }] }), "en"), [
    "Stopped",
    "The Mac is on battery; it goes on once it is plugged in.",
    "Attempt 1 of 3",
    "Goes 1st tonight",
  ]);
  // A place tonight only for one that waits or stopped; a reason the words do not know adds no line.
  assert.deepEqual(missionLines(mission({ state: "working", next: 1 }), "es"), ["Construyendo"]);
  assert.deepEqual(missionLines(mission({ state: "stopped", end_reason: "something_else" }), "es"), ["Detenido"]);
});

test("I86-4: the section says to keep the MacBook open and plugged in", () => {
  assert.equal(NOCHE_WORDS.es.keepOpen, "Deja la MacBook abierta y conectada");
  assert.ok(NOCHE_WORDS.en.keepOpen.length > 10);
});

test("I86-4: no ticket key, branch, or the forbidden words in any of the screen's words", () => {
  const collect = (v: unknown, out: string[]): string[] => {
    if (typeof v === "string") out.push(v);
    else if (typeof v === "function") {
      const fn = v as (...a: unknown[]) => unknown;
      // Every function here takes numbers or strings, or one list of strings: call it with plain samples.
      let made: unknown;
      try {
        made = fn(...Array.from({ length: fn.length }, (_, i) => i + 1));
      } catch {
        made = fn(["Veo el recibo"]);
      }
      collect(made, out);
    } else if (v && typeof v === "object") for (const x of Object.values(v)) collect(x, out);
    return out;
  };
  for (const lang of LANGS) {
    const all = collect(NOCHE_WORDS[lang], []);
    assert.ok(all.length > 50, `${lang}: ${all.length}`);
    for (const s of all) {
      assert.doesNotMatch(s, /\b[A-Z]{2,6}-I?\d+/, `${lang}: a ticket key in «${s}»`);
      assert.doesNotMatch(s, /sandbox|plania\/|\bgates?\b|\bgated\b|compuerta/i, `${lang}: «${s}»`);
    }
  }
});
