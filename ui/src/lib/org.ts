// PLA-I33: the words and rules of Compañía como organización (ADR 31c1cead, Design 3a2c3385). Pure: the
// pages and the tests read the same functions. Spend is tokens, never money.
// PLA-I2-10: the words are in ORG_WORDS, in both languages; each function takes the language last. The constants
// that hold words (LIGHT, MEMBER_STATE, ACTION_LABEL, ACTION_EFFECT) keep their Spanish for their readers; the screen
// reads actionEffect().
import type { Plumbed } from "./compania";
import { tokens, type Tone } from "./compania";
import type { MachinePlumbing, OrgLight, OrgMember, OrgMemberState, OrgPlumbing, ThreadAction, ThreadActionState, ThreadMessage } from "./api";
import { defineWords, getLanguage, words, type Language } from "./i18n.js";

export const ORG_WORDS = defineWords({
  es: {
    light: { ok: "Bien", needs_owner: "Te necesita", failed: "Falló", blocked: "Bloqueado", late: "Atrasado", quiet: "Quieto", paused: "En pausa" } as Record<OrgLight, string>,
    // Role names stay as they are in English, but for the specialists' plain words and the owner.
    role: {
      "product-owner": "PO",
      po: "PO",
      research: "Research",
      artist: "Artist",
      taller: "Taller",
      qa: "QA",
      copy: "Copy",
      seguridad: "Seguridad",
      marketing: "Marketing",
      data: "Data",
      asistente: "Asistente",
      owner: "Tú",
    } as Record<string, string>,
    memberState: { running: "trabajando", idle: "libre", waiting_owner: "te espera", paused: "en pausa" } as Record<OrgMemberState, string>,
    // the plumbing line: "912k · 1 en marcha"
    stopped: "detenida",
    nothingRuns: "nada corre",
    running: (n: number) => `${n} en marcha`,
    // PLA-43: an approve button names its effect.
    action: { aceptar: "Aprobar y cerrar", cambios: "Pedir cambios", responder: "Responder", fusionar: "Aprobar y pasar a prueba" } as Record<ThreadAction, string>,
    effect: {
      aceptar: "La entrega pasa a Hecho y arranca el siguiente paso.",
      fusionar: "Se integra a la copia de prueba; lo publicado no cambia. Luego arranca el siguiente paso.",
    } as Partial<Record<ThreadAction, string>>,
    done: { aceptar: "Aprobado · cerrado", cambios: "Cambios pedidos", responder: "Respondido", fusionar: "Aprobado · en la copia de prueba" } as Record<ThreadAction, string>,
    // PLA-I99-11: a step of an initiative built on one branch, accepted: it lands with the initiative's PR.
    landsWith: (title: string) => `Aprobado · llega con «${title}»`,
    // PLA-I99-11: the line under Aprobar on a step of an initiative built on one branch.
    landsWithEffect: (title: string) => `Queda aprobado; llega a la copia de prueba con «${title}», cuando se integre la iniciativa completa.`,
  },
  en: {
    light: { ok: "Fine", needs_owner: "Needs you", failed: "Failed", blocked: "Blocked", late: "Late", quiet: "Quiet", paused: "Paused" },
    role: {
      "product-owner": "PO",
      po: "PO",
      research: "Research",
      artist: "Artist",
      taller: "Taller",
      qa: "QA",
      copy: "Copy",
      seguridad: "Security",
      marketing: "Marketing",
      data: "Data",
      asistente: "Asistente",
      owner: "You",
    },
    memberState: { running: "working", idle: "free", waiting_owner: "waiting on you", paused: "paused" },
    stopped: "stopped",
    nothingRuns: "nothing running",
    running: (n: number) => `${n} running`,
    action: { aceptar: "Approve and close", cambios: "Ask for changes", responder: "Reply", fusionar: "Approve and move to testing" },
    effect: {
      aceptar: "The delivery moves to Done and the next step starts.",
      fusionar: "It goes into the test copy; what is published does not change. Then the next step starts.",
    },
    done: { aceptar: "Approved · closed", cambios: "Changes asked", responder: "Replied", fusionar: "Approved · in the test copy" },
    landsWith: (title: string) => `Approved · lands with “${title}”`,
    landsWithEffect: (title: string) => `It stays approved; it reaches the test copy with “${title}”, once the whole initiative lands.`,
  },
});

// ---- the light of a team (card and project header)

const LIGHT_TONE: Record<OrgLight, Tone> = { ok: "ok", needs_owner: "stop", failed: "stop", blocked: "stop", late: "warn", quiet: "warn", paused: "idle" };
const lightsIn = (language: Language) =>
  Object.fromEntries(Object.entries(LIGHT_TONE).map(([k, tone]) => [k, { word: words(ORG_WORDS, language).light[k as OrgLight], tone }])) as Record<
    OrgLight,
    { word: string; tone: Tone }
  >;
/** The Spanish words, kept for their readers. */
export const LIGHT: Record<OrgLight, { word: string; tone: Tone }> = lightsIn("es");

// The worst first (PLA-I36-1), then the rest by name; paused last.
const LIGHT_RANK: Record<OrgLight, number> = { needs_owner: 0, failed: 1, blocked: 2, late: 3, quiet: 4, ok: 5, paused: 6 };
export const byLight = <T extends { light: OrgLight; slug: string }>(a: T, b: T) =>
  (LIGHT_RANK[a.light] ?? 9) - (LIGHT_RANK[b.light] ?? 9) || a.slug.localeCompare(b.slug);

// ---- roles: PO, Research, Artist, Taller, then specialists, in that order

export const roleName = (role: string, language: Language = getLanguage()) =>
  words(ORG_WORDS, language).role[role] ?? role.charAt(0).toUpperCase() + role.slice(1);
const ROLE_ORDER = ["product-owner", "po", "research", "artist", "taller", "qa", "copy", "seguridad", "marketing", "data"];
const rank = (role: string) => {
  const i = ROLE_ORDER.indexOf(role);
  return i === -1 ? ROLE_ORDER.length : i;
};
export const byRole = (a: OrgMember, b: OrgMember) => rank(a.role) - rank(b.role) || a.agent.localeCompare(b.agent);

// ---- a teammate's state

const MEMBER_TONE: Record<OrgMemberState, Tone> = { running: "ok", idle: "idle", waiting_owner: "stop", paused: "idle" };
const memberStatesIn = (language: Language) =>
  Object.fromEntries(Object.entries(MEMBER_TONE).map(([k, tone]) => [k, { word: words(ORG_WORDS, language).memberState[k as OrgMemberState], tone }])) as Record<
    OrgMemberState,
    { word: string; tone: Tone }
  >;
/** The Spanish words, kept for their readers. */
export const MEMBER_STATE: Record<OrgMemberState, { word: string; tone: Tone }> = memberStatesIn("es");

// ---- the plumbing line: "912k · 1 en marcha". PLA-21: no budgets, so no limit and no red for tokens.

export function plumbingLine(p: OrgPlumbing, language: Language = getLanguage()): { text: string; tone: Tone } {
  const w = words(ORG_WORDS, language);
  const state = p.paused ? w.stopped : p.running === 0 ? w.nothingRuns : w.running(p.running);
  return { text: `${tokens(p.spend)} · ${state}`, tone: p.paused ? "idle" : "ok" };
}

// ---- threads

export const THREAD_PAGE = 30;

// PLA-43: an approve button names its effect. fusionar is a delivery with a PR (merged into the test copy, never
// main); aceptar is one without (the ticket goes to Done). The server offers exactly one of the two.
/** The Spanish labels, kept for their readers. */
export const ACTION_LABEL: Record<ThreadAction, string> = ORG_WORDS.es.action;
// What each approve button does, in one line under the buttons.
/** The Spanish lines, kept for their readers; the screen reads actionEffect(). */
export const ACTION_EFFECT: Partial<Record<ThreadAction, string>> = ORG_WORDS.es.effect;
export const actionEffect = (a: ThreadAction, language: Language = getLanguage()): string | undefined => words(ORG_WORDS, language).effect[a];
/** The one line under a message's approve button. PLA-I99-11: a step that lands with its initiative says so. */
export function messageEffect(m: Pick<ThreadMessage, "actions" | "lands_with">, language: Language = getLanguage()): string | undefined {
  if (m.lands_with && m.actions.includes("aceptar")) return words(ORG_WORDS, language).landsWithEffect(m.lands_with);
  return m.actions.map((a) => actionEffect(a, language)).find(Boolean);
}
// "Aprobado · cerrado", "Aprobado · en la copia de prueba", "Cambios pedidos · el PO despierta".
// The server records every approve as action "aceptar"; a merge carries result.merged.
export function actionStateText(s: ThreadActionState, language: Language = getLanguage()): string {
  const { done, landsWith } = words(ORG_WORDS, language);
  const raw = s.result;
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (s.action === "fusionar" || (s.action === "aceptar" && obj?.merged)) return done.fusionar;
  // PLA-I99-11: an accepted step of an initiative built on one branch: nothing merged, it lands with its initiative.
  if (s.action === "aceptar" && typeof obj?.lands_with === "string" && obj.lands_with) return landsWith(obj.lands_with);
  if (s.action === "aceptar") return done.aceptar;
  const head = done[s.action] ?? s.action;
  // The server records an object ({ticket, status}); never print it raw.
  const result = typeof raw === "string" ? raw.trim() : obj ? String(obj.status ?? "").slice(0, 12) : "";
  if (!result) return head;
  return result.toLowerCase().startsWith(head.toLowerCase()) ? result : `${head} · ${result}`;
}

// A message waits on the owner while it offers an action nobody took yet.
export const waitsOnOwner = (m: ThreadMessage) => m.actions.length > 0 && m.action_state === null;

// The thread opens on its last THREAD_PAGE messages, with "Ver anteriores" for the rest (open question 1).
export const visibleMessages = (messages: ThreadMessage[], shown: number) => {
  const sorted = [...messages].sort((a, b) => a.at.localeCompare(b.at));
  return { messages: sorted.slice(Math.max(0, sorted.length - shown)), hidden: Math.max(0, sorted.length - shown) };
};

// ---- Máquina: the plumbing blocks reuse the PLA-I30 pieces, which read this shape.
export const plumbedOf = (p: MachinePlumbing): Plumbed => ({
  company: p.company,
  settings: p.settings,
  week: p.week,
  projects: p.usage.projects,
  runs: p.runs,
  plan: p.plan,
});
