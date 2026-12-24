// PLA-I125-4: what the owner has chosen about each thing that is not right and not sent yet. The card, its photos and the
// live app (another page) show the same choices, so they live outside them, in this tab, like what was pointed at
// (marcas-revision.ts). They are of one version: a newer one starts with none.
import { useSyncExternalStore } from "react";
import type { Eleccion, Elegidas } from "./resultado.js";

const STORE = "plania.elegidas:";
const NONE: Elegidas = {};
const kept = new Map<string, Elegidas>();
const heard = new Set<() => void>();
const nameOf = (slug: string, r: { key: string; commit: string | null }) => `${slug}/${r.key}@${r.commit ?? ""}`;

function read(name: string): Elegidas {
  const had = kept.get(name);
  if (had) return had;
  let out = NONE;
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORE + name) ?? "null") as unknown;
    if (raw && typeof raw === "object" && !Array.isArray(raw)) out = raw as Elegidas;
  } catch {
    // no storage, or not ours: starts empty
  }
  kept.set(name, out);
  return out;
}

export function elegir(slug: string, r: { key: string; commit: string | null }, item: string, what: Eleccion): void {
  const name = nameOf(slug, r);
  const next = { ...read(name), [item]: what };
  kept.set(name, next);
  try {
    sessionStorage.setItem(STORE + name, JSON.stringify(next));
  } catch {
    // no storage: it lasts as long as the page
  }
  for (const f of heard) f();
}

const subscribe = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};
export function useElegidas(slug: string, r: { key: string; commit: string | null }): Elegidas {
  const get = () => read(nameOf(slug, r));
  return useSyncExternalStore(subscribe, get, get);
}
