// PLA-I125-5: the rehearsal app behind the live proxy and inside a page of another address, as Plania's screen shows it.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { BrowserPage } from "../../src/captures/camara/tipos.js";
import { openFront, setVivoDeps } from "../../src/captures/vivo.js";
import { VIEWPORTS } from "../../src/captures/settings.js";
import { Foto } from "./foto.js";

export type Oido = { type: string; route: string } & Record<string, unknown>;
export type Frente = {
  open(path: string): Promise<void>;
  tell(m: Record<string, unknown>): void;
  hear(type: string): Promise<Oido>;
  press(x: number, y: number): Promise<void>;
  photo(): Promise<{ foto: Foto & { png: Buffer } }>;
};

export async function conFrente(app: string, page: BrowserPage, work: (f: Frente) => Promise<void>): Promise<void> {
  setVivoDeps({ tailscale: null }); // never this machine's own
  let around = "";
  const front = await openFront("ensayo", { target: Number(new URL(app).port), cookies: [], used: () => undefined, host: () => "localhost", framed: { origins: () => [around] } });
  const outer = createServer((q, s) =>
    s.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><style>body{margin:0}iframe{border:0;width:100vw;height:100vh;display:block}</style>
      <iframe src="${front.local_url}${new URL(q.url!, "http://x").searchParams.get("at")}"></iframe>
      <script>window.heard = []; addEventListener('message', (e) => { if (e.origin === '${front.local_url}' && e.data.plania === 1) heard.push(e.data); });</script>`),
  );
  await new Promise<void>((r) => outer.listen(0, "127.0.0.1", () => r()));
  around = `http://127.0.0.1:${(outer.address() as AddressInfo).port}`;
  const post = (m: unknown) => page.evaluate(`document.querySelector('iframe').contentWindow.postMessage(${JSON.stringify(m)}, '${front.local_url}')`);
  let last: Promise<unknown> = Promise.resolve();
  try {
    await work({
      async open(path) {
        await page.goto(`${around}/?at=${path}`);
      },
      tell(m) {
        last = last.then(() => post({ ...m, plania: 1 }));
      },
      async hear(type) {
        await last;
        for (const until = Date.now() + 10_000; Date.now() < until; await new Promise((r) => setTimeout(r, 50))) {
          const m = await page.evaluate<Oido | null>(`(() => { const i = heard.findIndex((m) => m.type === '${type}'); return i < 0 ? null : heard.splice(i, 1)[0]; })()`);
          if (m) return m;
        }
        return assert.fail(`the page never said «${type}»`);
      },
      async press(x, y) {
        await last;
        await post({ press: [x, y] });
      },
      async photo() {
        const png = await page.screenshot(false);
        return { foto: Object.assign(await Foto.de(png, VIEWPORTS.desktop.scale), { png }) };
      },
    });
  } finally {
    outer.closeAllConnections();
    outer.close();
    await front.close();
  }
}
