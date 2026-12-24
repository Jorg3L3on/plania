// PLA-394: the key of Plania's page. A browser gives the session's cookie to every port of this host, a product app's too;
// what a page keeps in its storage it gives to no other port. So signing in answers two keys to this page, and the server
// wants them besides the cookie (src/auth/session.ts):
//   page   goes in a header of every request made here (pedir);
//   view   goes in the address of what the browser loads by itself: the live stream and the downloads (conVer).
// Every call to Plania's API goes through pedir: a plain fetch is refused (test/pla-394-pantalla.test.ts looks for one).
const KEEP = "plania.llave";
type Llave = { page: string; view: string };
// Where storage is closed (a private window) it lasts as long as the tab.
let held: Llave | null = null;

function read(): Llave | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEEP) ?? "null") as Llave | null;
    if (v?.page && v.view) return v;
  } catch {
    // no storage, or not ours
  }
  return held;
}
function keep(v: Llave | null): void {
  held = v;
  try {
    if (v) localStorage.setItem(KEEP, JSON.stringify(v));
    else localStorage.removeItem(KEEP);
  } catch {
    // held in memory
  }
}
/** Signed out: the keys are worth nothing any more. */
export const soltarLlave = (): void => keep(null);

export async function pedir(url: string, init: RequestInit = {}): Promise<Response> {
  const page = read()?.page;
  const headers = new Headers(init.headers);
  if (page) headers.set("X-Plania-Page", page);
  const res = await fetch(url, { credentials: "same-origin", ...init, headers });
  // A sign-in, or the first start: the only answers that bring them.
  const [mine, view] = [res.headers?.get("X-Plania-Page"), res.headers?.get("X-Plania-View")];
  if (mine && view) keep({ page: mine, view });
  return res;
}

/** An address the browser opens by itself, with the key that lets it read. */
export function conVer(url: string): string {
  const view = read()?.view;
  return view ? `${url}${url.includes("?") ? "&" : "?"}ver=${view}` : url;
}
