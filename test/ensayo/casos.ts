// PLA-I125-2: the rehearsal's cases, one per way a photo has been wrong. `correct` says what a correct photo is, `from`
// which fixes in the history it stands for. The code under test is the real one (shoot, logIn and prepareAccount of
// src/captures/run.ts) with a real browser: only the app is made up.
// The rule (docs/developers.md): no photo fix lands without its case here.
import assert from "node:assert/strict";
import { ownerOf, type FailureReason } from "../../src/captures/reasons.js";
import { CameraFailure, type Browser, type LaunchBrowser } from "../../src/captures/camara/tipos.js";
import { logIn, prepareAccount, shoot, type Exec, type ViewPage } from "../../src/captures/run.js";
import { pageReadScript } from "../../src/captures/veredicto/pagina.js";
import { VIEWPORTS, type CaptureSettings, type ViewportName } from "../../src/captures/settings.js";
import { conFrente, type Oido } from "./frente.js";
import { AMARILLO, AZUL, CANVAS, CUENTAS, LOGIN, MORADO, ROJO, VERDE, VIVAS, type Ensayo } from "./app.js";
import { Foto } from "./foto.js";

export type Escena = { app: Ensayo; launch: LaunchBrowser; keep?: (name: string, png: Buffer) => void };
export type Caso = { key: string; name: string; from: string; correct: string; run(e: Escena): Promise<void> };

const SESSION = { login_path: LOGIN, user_field: "correo", password_field: "clave", user: "ana@example.com", password_command: "clave {user}" };
const SETTINGS = { pages: [], session: SESSION } as unknown as CaptureSettings;
/** Short for the pages that never get ready; the others are far below it. */
const LIMIT_MS = 12_000;

async function withBrowser<T>(e: Escena, work: (b: Browser) => Promise<T>): Promise<T> {
  const b = await e.launch();
  try {
    return await work(b);
  } finally {
    await b.close();
  }
}

type Taken = Awaited<ReturnType<typeof shoot>> & { foto: Foto };
async function take(e: Escena, b: Browser, path: string, view: Partial<ViewPage> = {}, size: ViewportName = "desktop", limitMs = LIMIT_MS): Promise<Taken> {
  await b.page.setViewport(VIEWPORTS[size]);
  const r = await shoot(b.page, e.app.url, { key: "ensayo", label: "Ensayo", path, ...view } as ViewPage, SETTINGS, limitMs);
  e.keep?.(`${path.slice(1).replaceAll("/", "-")}-${size}`, r.png);
  return { ...r, foto: await Foto.de(r.png, VIEWPORTS[size].scale) };
}

/** No photo, and why: the reason and, through it, who fixes it. */
async function refused(e: Escena, b: Browser, path: string, reason: FailureReason, view: Partial<ViewPage> = {}, limitMs = LIMIT_MS): Promise<void> {
  const got = await take(e, b, path, view, "desktop", limitMs).then(
    () => "a photo",
    (x: unknown) => (x instanceof CameraFailure ? x.reason : `an error with no reason: ${String(x)}`),
  );
  assert.equal(got, reason, `${path} should give no photo, for ${reason} (${ownerOf(reason)}'s), and gave ${got}`);
}

/** The commands a project gives for its test accounts, answered by the rehearsal app. */
const execOf =
  (app: Ensayo): Exec =>
  async (command, o) => {
    const [what, a, b] = command.split(" ");
    if (what === "clave") app.clave(a!, o.stdin!.split("\n")[0]!);
    if (what === "sembrar" && !app.sembrar(a!, b!)) return { code: 1, stdout: "", stderr: 'duplicate key value violates unique constraint "citas_id"\n' };
    return { code: 0, stdout: "", stderr: "" };
  };

async function signIn(e: Escena, b: Browser, user: string): Promise<void> {
  const acct = await prepareAccount(execOf(e.app), { as: null, user, password_command: SESSION.password_command } as Parameters<typeof prepareAccount>[1], { checkout: "." });
  assert.ok("password" in acct);
  assert.equal(await logIn(b.page, e.app.url, { ...SESSION, user } as NonNullable<CaptureSettings["session"]>, acct.password, 8_000, 5_000), null);
}

export const CASOS: Caso[] = [
  {
    key: "datos-que-chocan",
    name: "Datos de prueba que chocan",
    from: "PLA-97, PLA-158, PLA-191",
    correct: "Each delivery's photo shows its own rows. When its rows could not go in, because another's have the same id, there is no photo: data_failed.",
    run: (e) =>
      withBrowser(e, async (b) => {
        const seed = (id: string, color: string) => prepareAccount(execOf(e.app), { as: "x", user: "ana@example.com", seed_command: `sembrar ${id} ${color}`, password_command: "clave {user}" } as Parameters<typeof prepareAccount>[1], { checkout: "." });
        assert.ok("password" in (await seed("cita-uno", VERDE)));
        assert.ok("password" in (await seed("cita-dos", AZUL)));
        (await take(e, b, "/citas/cita-uno")).foto.shows(200, 200, VERDE, "the first delivery's row");
        (await take(e, b, "/citas/cita-dos")).foto.shows(200, 200, AZUL, "the second delivery's row");
        const clash = await seed("cita-uno", ROJO);
        assert.equal("reason" in clash && clash.reason, "data_failed");
        (await take(e, b, "/citas/cita-uno")).foto.shows(200, 200, VERDE, "the first row, untouched");
      }),
  },
  {
    key: "pagina-lenta",
    name: "Página lenta",
    from: "PLA-383, PLA-384, PLA-385, PLA-I82-2",
    correct: "The data and the picture are both in, with no grey placeholder and no half-done fade. A page that never finishes gives no photo: camera_not_ready.",
    run: (e) =>
      withBrowser(e, async (b) => {
        const { foto } = await take(e, b, "/lenta");
        foto.shows(200, 150, VERDE, "the data");
        foto.shows(150, 400, MORADO, "the picture");
        await refused(e, b, "/ocupada", "camera_not_ready", {}, 2_500);
        await refused(e, b, "/colgada", "camera_not_ready", {}, 2_500);
        await refused(e, b, "/inquieta", "camera_not_ready", {}, 2_500);
      }),
  },
  {
    key: "grafica-tardia",
    name: "Gráfica que se dibuja tarde",
    from: "PLA-388",
    correct: "The chart's line reaches its last point, and decoration that moves for ever does not hold the photo.",
    run: (e) =>
      withBrowser(e, async (b) => {
        const { foto } = await take(e, b, "/grafica");
        foto.shows(10, 150, AZUL, "the line's start");
        foto.shows(595, 150, AZUL, "the line's end");
      }),
  },
  {
    key: "barra-fija",
    name: "Barra fija en la página completa",
    from: "PLA-I82-4, PLA-I109-3",
    correct: "On the whole page the top bar shows once at the top, the bottom bar once at the foot, the first screen is as tall as the window, and a picture that loads on scroll is there.",
    run: (e) =>
      withBrowser(e, async (b) => {
        for (const size of ["desktop", "phone"] as const) {
          const { foto } = await take(e, b, "/barra", { full_page: true }, size);
          const h = VIEWPORTS[size].height;
          const tall = 50 + h + 1500 + 200 + 100;
          assert.equal(foto.height, tall, `${size}: the whole page`);
          assert.deepEqual(foto.runs(20, ROJO), [[0, 50]], `${size}: the top bar, once`);
          assert.deepEqual(foto.runs(20, AMARILLO), [[50, 50 + h]], `${size}: the first screen`);
          assert.deepEqual(foto.runs(20, AZUL), [[tall - 60, tall]], `${size}: the bottom bar, once`);
          assert.deepEqual(foto.runs(20, MORADO), [[50 + h + 1500, 50 + h + 1700]], `${size}: the lazy picture`);
          const { foto: strip } = await take(e, b, "/tira", { full_page: true }, size);
          assert.deepEqual([strip.runs(20, ROJO), strip.runs(20, AZUL)], [[[0, 24]], [[2988, 3000]]], `${size}: a strip drawn by ::before or ::after, once`);
        }
      }),
  },
  {
    key: "entrar-con-clave",
    name: "Entrar con contraseña",
    from: "PLA-153, PLA-166, PLA-168, PLA-311, PLA-346",
    correct: "The private page, signed in as the test account, on desktop and on phone. A visit that lands on the sign-in form gives no photo: login_required.",
    run: (e) =>
      withBrowser(e, async (b) => {
        await refused(e, b, "/privado", "login_required", { session: true });
        await signIn(e, b, "ana@example.com");
        for (const size of ["desktop", "phone"] as const) (await take(e, b, "/privado", { session: true }, size)).foto.shows(200, 200, CUENTAS["ana@example.com"]!, `Ana's page on ${size}`);
      }),
  },
  {
    key: "cuenta-sin-permiso",
    name: "Cuenta que no puede pasar",
    from: "PLA-I125-7, PLA-398",
    correct: "No photo: login_required, the setup's, when the app refuses the account (401, 403) or draws its sign-in at the page's own address, whatever its button says: the page is the one a visitor with no session gets. A page that asks for a password for something else (to change the address, to add a user, to connect another account while signed in) is photographed.",
    run: (e) =>
      withBrowser(e, async (b) => {
        await signIn(e, b, "ana@example.com");
        for (const p of ["/vetado", "/vencido", "/entrar-aqui", "/entrar-continuar", "/entrar-1", "/entrar-2", "/entrar-3", "/entrar-4"]) await refused(e, b, p, "login_required", { session: true });
        for (const p of ["/cambiar-clave", "/alta", "/cambiar-correo", "/crear-usuario", "/con-sesion", "/mi-correo"]) (await take(e, b, p, { session: true })).foto.shows(200, 200, VERDE, p);
      }),
  },
  {
    key: "no-existe",
    name: "Página que no existe",
    from: "PLA-I92-3, PLA-383, PLA-I114-5",
    correct: "No photo: page_not_found, whether the app says so with its status, a mark or a heading. A list with no results is a real page.",
    run: (e) =>
      withBrowser(e, async (b) => {
        for (const p of ["/no-hay-tal-pagina", "/perdida-200", "/perdida-marca"]) {
          await refused(e, b, p, "page_not_found");
          // PLA-I125-7: a view that shows a state on purpose is no excuse for it.
          await refused(e, b, p, "page_not_found", { estado: "sin resultados", empty_ok: true });
        }
        (await take(e, b, "/sin-resultados", { estado: "sin resultados", empty_ok: true })).foto.shows(200, 200, VERDE, "the empty list, shown on purpose");
        (await take(e, b, "/sin-resultados")).foto.shows(200, 200, VERDE, "the empty list");
      }),
  },
  {
    key: "pagina-de-error",
    name: "Página de error",
    from: "PLA-76, PLA-I92-3",
    correct: "No photo: page_error, for a server error, the framework's error notice and a screen left blank by a broken script.",
    run: (e) =>
      withBrowser(e, async (b) => {
        for (const p of ["/roto", "/roto-aviso", "/roto-blanco"]) await refused(e, b, p, "page_error");
      }),
  },
  {
    key: "direccion-equivocada",
    name: "Desvío a otra dirección",
    from: "PLA-I74-10, PLA-I82-3, PLA-I114-7",
    correct: "No photo of the page it was sent to: wrong_address, or login_required when that page is the sign-in form.",
    run: (e) =>
      withBrowser(e, async (b) => {
        await refused(e, b, "/desvio", "wrong_address");
        await refused(e, b, "/desvio-js", "wrong_address");
        await refused(e, b, "/desvio-entrar", "login_required");
      }),
  },
  {
    key: "dos-a-la-vez",
    name: "Dos trabajos a la vez",
    from: "PLA-52, PLA-106, PLA-I99-8, PLA-I108-4",
    correct: "Two photos taken at the same time, by two accounts, each show their own.",
    run: async (e) => {
      const one = (user: string) =>
        withBrowser(e, async (b) => {
          await signIn(e, b, user);
          return (await take({ ...e, keep: undefined }, b, "/privado", { session: true })).foto;
        });
      const users = Object.keys(CUENTAS);
      const fotos = await Promise.all(users.map(one));
      for (const [i, user] of users.entries()) fotos[i]!.shows(200, 200, CUENTAS[user]!, user);
    },
  },
  {
    key: "parte-encuadrada",
    name: "Parte que hay que encuadrar",
    from: "PLA-I82-4, PLA-I109-2, PLA-I109-3",
    correct: "The box kept with the photo is exactly the part, also when it is a fixed bar. A part that is not on the page gives no photo: change_broke_page.",
    run: (e) =>
      withBrowser(e, async (b) => {
        for (const [scroll, color] of [["#pagos", MORADO], ["#barra", AZUL]] as const) {
          const { foto, part } = await take(e, b, "/parte", { full_page: true, scroll });
          assert.ok(part, `${scroll} has a box`);
          assert.deepEqual(foto.runs(part.x + 5, color), [[part.y, part.y + part.h]], `${scroll}: the box and the picture agree`);
        }
        await refused(e, b, "/parte", "change_broke_page", { scroll: "#no-esta" });
      }),
  },
  {
    key: "color-del-poster",
    name: "Color que no se estira",
    from: "PLA-I125-2 (the Filmia poster colour)",
    correct: "A 30rem backdrop and a light fixed to the window colour their own place and nothing below the first screen. A colour the page spreads over its own height is photographed as the page spreads it.",
    run: (e) =>
      withBrowser(e, async (b) => {
        const { foto } = await take(e, b, "/poster", { full_page: true });
        assert.deepEqual(foto.runs(10, ROJO).at(0), [0, 480], "the backdrop");
        for (let y = VIEWPORTS.desktop.height; y < foto.height; y += 50) foto.shows(10, y, CANVAS, "below the first screen");
        const whole = (await take(e, b, "/poster-pagina", { full_page: true })).foto;
        assert.equal(whole.height, 3000);
        for (const [y, red] of [[100, 200], [630, 150], [1020, 100], [1530, 60], [2040, 20], [2520, 10]] as const) assert.ok(Math.abs(whole.at(10, y)[0] - red) <= 3, `at ${y} the page's own red is ${red}, and the photo has ${whole.at(10, y)[0]}`);
      }),
  },
  {
    key: "desplaza-adentro",
    name: "Página que se mueve por dentro",
    from: "PLA-I125-6 (the audit: only the first screen)",
    correct: "The whole list is in the photo, its bar once at the top, the part framed where it is drawn, and the app is left as it was.",
    run: (e) =>
      withBrowser(e, async (b) => {
        for (const size of ["desktop", "phone"] as const) {
          const { foto, part } = await take(e, b, "/adentro", { full_page: true, scroll: "#pagos" }, size);
          assert.equal(foto.height, 50 + 1500 + 120 + 400 + 40, `${size}: the whole list`);
          assert.deepEqual(foto.runs(20, ROJO), [[0, 50]], `${size}: the bar, once`);
          assert.deepEqual(foto.runs(210, AZUL), [[foto.height - 40, foto.height]], `${size}: its last line`);
          assert.deepEqual(part && [part.x, part.y, part.w, part.h], [200, 1550, 300, 120], `${size}: the part`);
          assert.deepEqual(foto.runs(210, MORADO), [[1550, 1670]], `${size}: the box and the picture agree`);
          const read = await b.page.evaluate<{ marks: Record<string, { box: { y: number } }> }>(pageReadScript({ selectors: ["#pagos"], words: [] }));
          assert.equal(read.marks["#pagos"]?.box.y, 1550, `${size}: what the page says of itself is where the photo shows it`);
        }
        assert.ok(await b.page.evaluate<boolean>("document.documentElement.scrollHeight <= innerHeight && document.getElementById('caja').scrollHeight > document.getElementById('caja').clientHeight && !document.getElementById('caja').style.minHeight"), "the app scrolls inside again");
      }),
  },
  {
    key: "pagina-muy-larga",
    name: "Página más larga que la foto",
    from: "PLA-I82-4, PLA-I125-6 (the audit: the 8,000 px cut)",
    correct: "A photo that does not reach the end says how tall the page is. When what was asked for is further down, the photo reaches it.",
    run: (e) =>
      withBrowser(e, async (b) => {
        const cut = await take(e, b, "/larga", { full_page: true });
        assert.deepEqual([cut.foto.height, b.page.proof!().full_height], [8000, 13120], "cut, and said");
        const down = await take(e, b, "/larga", { full_page: true, scroll: "#pagos" });
        assert.deepEqual(down.foto.runs(50, MORADO), [[11000, 11120]], "the part is in the photo");
        assert.equal(b.page.proof!().full_height, 13120);
      }),
  },
  {
    key: "app-en-vivo",
    name: "App en vivo dentro de la revisión",
    from: "PLA-I125-5",
    correct: "The app draws inside another page whether it comes whole, compressed or in parts, and with any policy. It goes to the asked part, and says which element was touched without the app hearing the touch. One that hides itself says so.",
    run: (e) =>
      withBrowser(e, (b) =>
        conFrente(e.app.url, b.page, async (f) => {
          await b.page.setViewport(VIEWPORTS.desktop);
          for (const at of Object.keys(VIVAS)) {
            await f.open(at);
            if (at === "/vivo/escondida") {
              await f.hear("hidden");
              continue;
            }
            assert.equal((await f.hear("ready")).route, at);
            f.tell({ type: "part", selector: "#pagos", byId: true, id: "x" });
            assert.equal((await f.hear("part")).ok, true, at);
            const { foto } = await f.photo();
            e.keep?.(at.slice(1).replaceAll("/", "-"), foto.png);
            // Drawn, and with its part in the middle of the window (outlined just outside it).
            foto.shows(1000, 400, MORADO, at);
            if (at === "/vivo/cerrada") continue; // it has no script to press with
            f.tell({ type: "point", on: true });
            await f.press(100, 330);
            const p: Oido = await f.hear("picked");
            assert.deepEqual([p.selector, p.text, p.kind], ['button[data-testid="pagar"]', "Pagar ahora", "button"], at);
            (await f.photo()).foto.shows(1000, 400, MORADO, `${at}: the app heard nothing`);
            f.tell({ type: "point", on: false });
            await f.press(100, 330);
            (await f.photo()).foto.shows(1000, 400, VERDE, `${at}: used again, it answers`);
          }
        }),
      ),
  },
];
