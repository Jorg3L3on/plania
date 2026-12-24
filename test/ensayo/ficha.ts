// PLA-I125-3: the rehearsal's film page, whole and broken. The broken one has one defect of each kind the verdict's
// mechanical checks look for, and nothing else wrong. Everything on it is made up.
const css = `<style>
  main{max-width:700px;margin:0 auto;padding:0 16px}section{margin:0 0 24px}h1,h2{margin:0 0 8px}p{margin:0 0 8px}
  .cartas{display:flex;gap:8px}.cartas a{display:block}.cartas svg{display:block;width:60px;height:80px;background:#8020a0}
  /* Decoration that lets the pointer through: the grain and the tint hide nothing; the picture under two shades does. */
  .grano,.velo,.velo *{position:absolute;inset:0;pointer-events:none}.grano{opacity:.08;background:#fff}.tinte{background:linear-gradient(180deg,rgb(14 17 20/.5),rgb(14 17 20/0))}
  .foto{width:100%;height:100%;opacity:.6}.sombra{background:linear-gradient(90deg,rgb(14 17 20/.85),rgb(14 17 20/.2)),linear-gradient(180deg,rgb(14 17 20/.7),rgb(14 17 20/.2))}
  nav{display:none}
  @media (max-width:500px){nav{display:flex;position:fixed;left:0;right:0;bottom:0;height:80px;background:#101418;color:#fff}}
</style>`;
const cards = (names: string[]) => `<div class="cartas">${names.map((n) => `<a href="/inicio"><svg></svg>${n}</a>`).join("")}</div>`;
// The same list as an app with no poster to show draws it: the initial on a plain card, the name beside the link; and
// (PLA-398) its last one as nothing but a link.
const drawn = (names: string[]) => `<ul class="cartas" style="list-style:none;margin:0;padding:0">${names.map((n, k) => k === names.length - 1 ? `<li><a href="/inicio">${n}</a></li>` : `<li><a href="/inicio"><svg></svg><span aria-hidden="true">${n[0]}</span></a><p>${n}</p></li>`).join("")}</ul>`;
const PIXEL = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='8'%3E%3Crect width='8' height='8' fill='%23802040'/%3E%3C/svg%3E";
const FRASE = "Arena, gusanos y mucho silencio entre todos.";

export function fichaDePelicula(rota: boolean): string {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Duna</title><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font:16px sans-serif;background:#fff}</style>${css}</head><body><main>
  <section style="height:300px"><h1>Duna</h1><p>Una familia llega a un planeta de arena.</p>${rota ? "<div><span>4.0</span> · <span>Tu nota</span></div>" : ""}</section>
  <section id="funcion" style="height:200px"><h2>Tu función</h2><p>${FRASE}</p><dl><div><dt>Tu nota</dt><dd><span>8</span><span>/10</span></dd></div></dl><button>Editar</button></section>
  ${rota ? `<section style="height:200px"><p>Mi registro</p><h2>Duna</h2><p>${FRASE}</p></section>` : `<section style="height:100px"><h2>Reparto</h2><p>Tres actores que nadie conoce.</p></section>`}
  <section style="height:${rota ? 120 : 300}px"><h2>Contra la crítica</h2><p>Dos puntos por encima.</p></section>
  <section style="height:200px"><h2>Si te gustó</h2>${cards(["Arrakis", "Solaris", "Contacto"])}</section>
  ${rota ? `<section style="height:200px"><h2>Relacionadas</h2>${drawn(["Solaris", "Marte", "Interior", "Arrakis"])}</section>` : ""}
  <section style="position:relative;height:120px"><h2>Dónde verla</h2><p>En la plataforma de siempre, hasta enero.</p>${rota ? `<div style="position:absolute;left:0;top:30px;width:420px;max-width:100%;height:50px;background:#d02020"></div>` : ""}</section>
  ${rota ? "" : `<section style="height:160px"><h2>Lo que sigue</h2><p>La segunda parte, el año que viene.</p></section>`}
  <section style="position:relative;height:160px"><h2>Sinopsis</h2><p>Un joven hereda un planeta y un problema.</p><div class="velo">${rota ? `<img class="foto" alt="" src="${PIXEL}"><div class="sombra"></div>` : `<canvas class="foto"></canvas><div class="tinte"></div>`}</div></section>
  <div class="grano"></div></main><nav><a href="/inicio">Inicio</a><a href="/inicio">Buscar</a></nav></body></html>`;
}
