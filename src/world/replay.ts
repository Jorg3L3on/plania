// PLA-I84-3 (Tu uso es la ley; new here, the fork never replayed a walk): Plania replays the owner's saved walk itself,
// in one headless Chrome tab on the copy its pass of the checks has up for that version (src/world/checks.ts). No
// Playwright: upstream's own DevTools launcher (launchChrome, src/captures/chrome.ts), a throwaway profile, the basics
// of the environment only.
//
// Each step is intent, so it is found the way a person finds it: by role and visible name, never by a selector or a
// position (the same idea as clickScript in src/captures/run.ts).
//   open            go to the copy's address plus the step's path.
//   click           a button, link, tab… whose accessible name (aria-label, aria-labelledby, its text, a submit's
//                   value, title) is the step's name: exact first, then one that contains it.
//   type            a text field named by its <label>, aria-label, placeholder or name: the value set the way React
//                   and plain pages both see it (the native setter, then input and change events).
//   choose          a select named the same way: the option whose text is the step's text.
//   check, uncheck  a box or a radio by name, clicked only when it is not already in the wanted state.
//   see             the text is visible on the page.
// A target looked for during ACTION_WAIT_MS and not there: target_not_found with that step's index. A `see` whose text
// never appears: failed. Every step done: passed. A replay that cannot run (no Chrome, the copy gone, a secret step
// with no test user) is error, which never counts (the rule of every check Plania runs).
//
// Secret steps (a password, a code, a card field the owner filled) were stored without their value. They are filled
// with a fresh random password that the project's own capture.session.password_command sets on capture.session.user
// right before the replay (El Probador's rule: no password is kept anywhere, nor logged, nor put in a note). Without a
// session setting the replay ends with note secret_unreplayable.
import { randomBytes } from "node:crypto";
import type { WalkStepData } from "../db/schema.js";
import type { CaptureSettings } from "../captures/settings.js";
import { launchChrome, type BrowserPage, type LaunchBrowser } from "../captures/chrome.js";
import { ACTION_POLL_MS, ACTION_WAIT_MS, checkoutEnv, shellExec, type Exec } from "../captures/run.js";
import { VIEWPORTS } from "../captures/settings.js";

export type ReplayResult = { outcome: "passed" | "failed" | "target_not_found" | "error"; step: number | null; note: string | null; durationMs: number };
export type ReplayDeps = {
  launch?: LaunchBrowser;
  exec?: Exec;
  /** The fresh password for a secret step (tests pin it). */
  password?: () => string;
  waitMs?: number;
  pollMs?: number;
  /** After each step that ran, with a still of the tab (proof clips take their frames here). */
  onStep?: (i: number, png: Buffer) => Promise<void> | void;
  /** PLA-I84-4: when a step's target is not found or its text not seen, with a still of the tab as it stopped (the old
   * side of a proof clip ends on it). */
  onStop?: (i: number, png: Buffer) => Promise<void> | void;
};

export type ReplayInput = {
  steps: WalkStepData[];
  /** The copy's address, e.g. http://127.0.0.1:3301 */
  base: string;
  /** The copy's code, where password_command runs; null when the copy has none. */
  checkout: string | null;
  /** The copy's own variables (its database URL): what password_command may see. */
  env?: Record<string, string>;
  session?: CaptureSettings["session"];
};

/** Notes Plania writes on a replay (hidden like the walk; never a typed value). */
export const REPLAY_NOTES = {
  secret: "secret_unreplayable",
  testUser: "test_user_failed",
  noChrome: "no_browser",
  notFound: (i: number) => `target_not_found at step ${i + 1}`,
  notSeen: (i: number) => `not seen at step ${i + 1}`,
} as const;

/** The script one step runs in the page: "ok", "missing" (no target yet) or "error". */
export function stepScript(s: WalkStepData, value?: string): string {
  return `(() => { /* __planiaWalkStep */
  const step = ${JSON.stringify({ action: s.action, role: s.role ?? "", name: s.name ?? "", text: s.text ?? "" })};
  const value = ${JSON.stringify(value ?? s.text ?? "")};
  const norm = (x) => String(x == null ? "" : x).replace(/\\s+/g, " ").trim().toLowerCase();
  const visible = (e) => { if (!e || !e.getBoundingClientRect) return false; const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.display !== "none"; };
  const byIds = (ids) => ids.split(/\\s+/).map((id) => document.getElementById(id)).filter(Boolean).map((n) => n.innerText || n.textContent || "").join(" ");
  const fieldName = (e) => {
    const a = e.getAttribute("aria-label"); if (a) return a;
    const l = e.getAttribute("aria-labelledby"); if (l) { const t = byIds(l); if (t.trim()) return t; }
    if (e.id) { const f = document.querySelector('label[for="' + e.id.replace(/["\\\\]/g, "") + '"]'); if (f) return f.innerText || f.textContent || ""; }
    const c = e.closest && e.closest("label"); if (c) return c.innerText || c.textContent || "";
    return e.getAttribute("placeholder") || e.getAttribute("title") || e.getAttribute("name") || "";
  };
  const nameOf = (e) => {
    const t = (e.tagName || "").toLowerCase();
    if (t === "input" || t === "textarea" || t === "select") {
      if (/^(submit|button|reset)$/.test((e.getAttribute("type") || "").toLowerCase())) return e.getAttribute("aria-label") || e.value || "";
      return fieldName(e);
    }
    const a = e.getAttribute("aria-label"); if (a) return a;
    const l = e.getAttribute("aria-labelledby"); if (l) { const x = byIds(l); if (x.trim()) return x; }
    return e.innerText || e.textContent || e.getAttribute("title") || e.getAttribute("alt") || "";
  };
  const SEL = {
    button: 'button, [role=button], input[type=submit], input[type=button], input[type=reset], summary',
    link: 'a[href], [role=link]',
    tab: '[role=tab]', menuitem: '[role=menuitem]', option: '[role=option]', switch: '[role=switch]',
    checkbox: 'input[type=checkbox], [role=checkbox]', radio: 'input[type=radio], [role=radio]',
    textbox: 'input:not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]):not([type=reset]):not([type=hidden]):not([type=image]), textarea, [role=textbox]',
    combobox: 'select, [role=combobox]',
  };
  const ANY = Object.keys(SEL).filter((k) => k !== "textbox" && k !== "combobox").map((k) => SEL[k]).join(", ");
  const selFor = () => {
    if (step.action === "type") return SEL.textbox;
    if (step.action === "choose") return SEL.combobox;
    if (step.action === "check" || step.action === "uncheck") return SEL.checkbox + ", " + SEL.radio + ", " + SEL.switch;
    return SEL[step.role] || ANY;
  };
  const find = () => {
    const want = norm(step.name);
    if (!want) return null;
    const all = [...document.querySelectorAll(selFor())].filter(visible);
    return all.find((e) => norm(nameOf(e)) === want) || all.find((e) => norm(nameOf(e)).includes(want)) || null;
  };
  if (step.action === "see") {
    const want = norm(step.text || step.name);
    return want && norm(document.body ? document.body.innerText : "").includes(want) ? "ok" : "missing";
  }
  const el = find();
  if (!el) return "missing";
  if (el.disabled) return "missing";
  if (step.action === "click") { el.click(); return "ok"; }
  if (step.action === "check" || step.action === "uncheck") {
    const want = step.action === "check";
    const on = "checked" in el ? !!el.checked : el.getAttribute("aria-checked") === "true";
    if (on !== want) el.click();
    return "ok";
  }
  if (step.action === "choose") {
    if ((el.tagName || "").toLowerCase() !== "select") { el.click(); return "ok"; }
    const o = [...el.options].find((x) => norm(x.text) === norm(step.text)) || [...el.options].find((x) => norm(x.text).includes(norm(step.text)));
    if (!o) return "missing";
    el.value = o.value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return "ok";
  }
  if (step.action === "type") {
    el.focus && el.focus();
    const proto = (el.tagName || "").toLowerCase() === "textarea" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value");
    if (setter && setter.set && "value" in el) setter.set.call(el, value); else el.textContent = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return "ok";
  }
  return "error";
})()`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Replays a walk's steps on one copy. Never throws: what could not run is an error with a note. */
export async function replayWalk(input: ReplayInput, deps: ReplayDeps = {}): Promise<ReplayResult> {
  const t0 = Date.now();
  const done = (outcome: ReplayResult["outcome"], step: number | null, note: string | null): ReplayResult => ({ outcome, step, note, durationMs: Date.now() - t0 });
  const base = input.base.replace(/\/$/, "");
  // A secret step needs the project's test user: a fresh password set on it now, used once, never kept.
  let password: string | null = null;
  if (input.steps.some((s) => s.secret)) {
    const sess = input.session;
    if (!sess || !input.checkout) return done("error", input.steps.findIndex((s) => s.secret), REPLAY_NOTES.secret);
    const pw = (deps.password ?? (() => randomBytes(18).toString("base64url")))();
    const r = await (deps.exec ?? shellExec)(sess.password_command.replaceAll("{user}", sess.user), { cwd: input.checkout, stdin: `${pw}\n${pw}\n`, timeoutMs: 120_000, env: checkoutEnv(input.env ?? {}) });
    if (r.code !== 0) return done("error", null, REPLAY_NOTES.testUser);
    password = pw;
  }
  let browser: Awaited<ReturnType<LaunchBrowser>>;
  try {
    browser = await (deps.launch ?? launchChrome)();
  } catch {
    return done("error", null, REPLAY_NOTES.noChrome);
  }
  const page: BrowserPage = browser.page;
  const waitMs = deps.waitMs ?? ACTION_WAIT_MS;
  const pollMs = deps.pollMs ?? ACTION_POLL_MS;
  try {
    await page.setViewport(VIEWPORTS.desktop);
    if (input.steps[0]?.action !== "open") await page.goto(`${base}/`);
    for (let i = 0; i < input.steps.length; i++) {
      const s = input.steps[i]!;
      if (s.action === "open") {
        const nav = await page.goto(`${base}${s.path && s.path.startsWith("/") ? s.path : "/"}`).catch(() => null);
        if (!nav) return done("error", i, `the copy did not answer at step ${i + 1}`);
      } else {
        const script = stepScript(s, s.secret ? (password ?? "") : undefined);
        const until = Date.now() + waitMs;
        let got = "missing";
        for (;;) {
          // A page in the middle of a navigation cannot evaluate: that is "not there yet".
          got = await page.evaluate<string>(script).catch(() => "missing");
          if (got !== "missing" || Date.now() >= until) break;
          await sleep(pollMs);
        }
        if (got === "missing") {
          if (deps.onStop) await deps.onStop(i, await page.screenshot(false).catch(() => Buffer.alloc(0)));
          return s.action === "see" ? done("failed", i, REPLAY_NOTES.notSeen(i)) : done("target_not_found", i, REPLAY_NOTES.notFound(i));
        }
        if (got !== "ok") return done("error", i, `step ${i + 1} could not run`);
      }
      if (deps.onStep) await deps.onStep(i, await page.screenshot(false).catch(() => Buffer.alloc(0)));
    }
    return done("passed", null, null);
  } catch {
    // Never the error's own text: it could hold what a script carried.
    return done("error", null, "the replay stopped");
  } finally {
    await browser.close().catch(() => undefined);
  }
}
