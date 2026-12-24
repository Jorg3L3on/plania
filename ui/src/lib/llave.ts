// PLA-394: the key of Plania's page. A browser gives the session's cookie to every port of this host, a product app's too;
// what a page keeps in its storage it gives to no other port. So signing in answers two keys to this page, and the server
// wants them besides the cookie (src/auth/session.ts):
//   page   goes in a header of every request made here (pedir);
//   view   goes in the address of what the browser loads by itself: the live stream and the downloads (conVer). It lasts
//          minutes (PLA-399), so it is not kept: the server gives another with every GET /api/session.
// Every call to Plania's API goes through pedir: a plain fetch is refused (test/pla-394-pantalla.test.ts looks for one).
const KEEP = "plania.llave";
type Llave = { page: string };
// Where storage is closed (a private window) it lasts as long as the tab.
let held: Llave | null = null;
let view: { key: string; at: number } | null = null;
/** Less than the server's five minutes (VIEW_KEY_MS), so it still holds when the browser gets to it. */
const VIEW_FRESH_MS = 3 * 60_000;

function read(): Llave | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEEP) ?? "null") as Llave | null;
    if (v?.page) return v;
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
export const soltarLlave = (): void => {
  view = null;
  keep(null);
};

export async function pedir(url: string, init: RequestInit = {}): Promise<Response> {
  const page = read()?.page;
  const headers = new Headers(init.headers);
  if (page) headers.set("X-Plania-Page", page);
  const res = await fetch(url, { credentials: "same-origin", ...init, headers });
  // The first only comes with a sign-in or the first start.
  const [mine, short] = [res.headers?.get("X-Plania-Page"), res.headers?.get("X-Plania-View")];
  if (short) view = { key: short, at: Date.now() };
  if (mine) keep({ page: mine });
  return res;
}

/** An address the browser opens by itself, with a key that lets it read for a few minutes: at once when there is one. */
export function conVer(url: string): string | Promise<string> {
  const now = () => (view && Date.now() - view.at < VIEW_FRESH_MS ? `${url}${url.includes("?") ? "&" : "?"}ver=${view.key}` : null);
  return now() ?? pedir("/api/session").then(() => now() ?? url);
}

/** What a download's link takes: its key is asked for when it is pressed, not when it is drawn. */
export const descarga = (url: string, also?: () => void) => ({
  href: url,
  download: true,
  onClick: (e: { preventDefault: () => void }): void => {
    e.preventDefault();
    also?.();
    void Promise.resolve(conVer(url)).then((to) => {
      const a = document.createElement("a");
      a.href = to;
      a.download = "";
      document.body.append(a);
      a.click();
      a.remove();
    });
  },
});
