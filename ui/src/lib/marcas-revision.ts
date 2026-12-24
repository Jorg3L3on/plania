// PLA-I125-5: what the owner has pointed at on one initiative's review and not sent yet. The review's photos and the
// live app (another page) add to the same list, so it lives outside both, in this tab, until his answer takes it.
import { useSyncExternalStore } from "react";
import type { Marca } from "./sala-types.js";

export const MAX_MARCAS = 12; // cleanMarcas (src/captures/preguntas.ts)
/** id: this list's own. saving: its picture is still being taken. */
export type MarcaPuesta = Marca & { id: string; saving?: boolean };

const STORE = "plania.marcas:";
const NONE: MarcaPuesta[] = [];
const lists = new Map<string, MarcaPuesta[]>();
const heard = new Set<() => void>();
const nameOf = (slug: string, initiative: string) => `${slug}/${initiative}`;

function read(name: string): MarcaPuesta[] {
  const had = lists.get(name);
  if (had) return had;
  let kept = NONE;
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORE + name) ?? "[]") as MarcaPuesta[];
    // A page that closed while a picture was being taken: the pin stays, without it.
    if (Array.isArray(raw) && raw.length) kept = raw.map(({ saving: _saving, ...m }) => m);
  } catch {
    // no storage, or not a list: starts empty
  }
  lists.set(name, kept);
  return kept;
}
function write(name: string, next: MarcaPuesta[]): void {
  lists.set(name, next);
  try {
    if (next.length) sessionStorage.setItem(STORE + name, JSON.stringify(next));
    else sessionStorage.removeItem(STORE + name);
  } catch {
    // no storage: it lasts as long as the page
  }
  for (const f of heard) f();
}

export function marcasDe(slug: string, initiative: string) {
  const name = nameOf(slug, initiative);
  return {
    list: () => read(name),
    /** Its id, or null when the list is full. */
    add(m: Marca, saving = false): string | null {
      const now = read(name);
      if (now.length >= MAX_MARCAS) return null;
      const id = crypto.randomUUID?.() ?? `${now.length}-${m.x}-${m.y}`;
      write(name, [...now, { ...m, id, ...(saving ? { saving } : {}) }]);
      return id;
    },
    set: (id: string, set: Partial<MarcaPuesta>) => write(name, read(name).map((m) => (m.id === id ? { ...m, ...set } : m))),
    remove: (id: string) => write(name, read(name).filter((m) => m.id !== id)),
    clear: () => read(name).length > 0 && write(name, NONE),
  };
}

/** The pins as the answer sends them. */
export const paraMandar = (list: readonly MarcaPuesta[]): Marca[] => list.map(({ id: _id, saving: _saving, ...m }) => m);

const subscribe = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};
export function useMarcas(slug: string | null, initiative: string | null): MarcaPuesta[] {
  const get = () => (slug && initiative ? read(nameOf(slug, initiative)) : NONE);
  return useSyncExternalStore(subscribe, get, get);
}
