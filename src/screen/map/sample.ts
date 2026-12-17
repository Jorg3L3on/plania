// PLA-I110-1: a small sample app's map (a shop), for tests and the demo server, so the Mapa door has something real to
// draw before the reader (PLA-I110-2) exists. Shaped like a real app: a home page, a menu bar, a part opened from a tab,
// screens that arrive from outside, one used by few, and pieces several screens share.
import type { MapInput } from "./store.js";

export const SAMPLE_MAP: MapInput = {
  status: "ok",
  framework: "next-app",
  commit: "0000000000000000000000000000000000000000",
  home: "/",
  parts: [
    { key: "inicio", name: "Inicio", place: "inicio", menuOrder: 0 },
    { key: "buscar", name: "Buscar", place: "barra", menuOrder: 1 },
    { key: "cesta", name: "Cesta", place: "barra", menuOrder: 2 },
    { key: "cuenta", name: "Cuenta", place: "barra", menuOrder: 3 },
    { key: "producto", name: "Producto", place: "abre", menuOrder: null },
    { key: "entrar", name: "Entrar", place: "fuera", menuOrder: null },
    { key: "admin", name: "Administración", place: "pocos", menuOrder: null },
  ],
  screens: [
    { route: "/", file: "src/app/page.tsx", part: "inicio", files: ["src/app/page.tsx", "src/components/tarjeta.tsx", "src/components/cabecera.tsx"] },
    { route: "/buscar", file: "src/app/buscar/page.tsx", part: "buscar", files: ["src/app/buscar/page.tsx", "src/components/tarjeta.tsx", "src/components/cabecera.tsx", "src/lib/precio.ts"] },
    { route: "/producto/[id]", file: "src/app/producto/[id]/page.tsx", part: "producto", files: ["src/app/producto/[id]/page.tsx", "src/components/cabecera.tsx", "src/lib/precio.ts"] },
    { route: "/producto/[id]/opiniones", file: "src/app/producto/[id]/opiniones/page.tsx", part: "producto", files: ["src/app/producto/[id]/opiniones/page.tsx", "src/components/cabecera.tsx"] },
    { route: "/cesta", file: "src/app/cesta/page.tsx", part: "cesta", files: ["src/app/cesta/page.tsx", "src/components/cabecera.tsx", "src/lib/precio.ts"] },
    { route: "/cuenta", file: "src/app/cuenta/page.tsx", part: "cuenta", files: ["src/app/cuenta/page.tsx", "src/components/cabecera.tsx"] },
    { route: "/cuenta/pedidos", file: "src/app/cuenta/pedidos/page.tsx", part: "cuenta", files: ["src/app/cuenta/pedidos/page.tsx", "src/components/cabecera.tsx", "src/lib/precio.ts"] },
    { route: "/entrar", file: "src/app/entrar/page.tsx", part: "entrar", files: ["src/app/entrar/page.tsx"] },
    { route: "/admin", file: "src/app/admin/page.tsx", part: "admin", files: ["src/app/admin/page.tsx"] },
  ],
  links: [
    { from: "/", to: "/producto/[id]" },
    { from: "/buscar", to: "/producto/[id]" },
    { from: "/producto/[id]", to: "/producto/[id]/opiniones" },
    { from: "/producto/[id]", to: "/cesta" },
    { from: "/cesta", to: "/cuenta/pedidos" },
    { from: "/cuenta", to: "/cuenta/pedidos" },
  ],
  pieces: [
    { file: "src/components/cabecera.tsx", name: "Cabecera", routes: ["/", "/buscar", "/producto/[id]", "/producto/[id]/opiniones", "/cesta", "/cuenta", "/cuenta/pedidos"] },
    { file: "src/components/tarjeta.tsx", name: "Tarjeta de producto", routes: ["/", "/buscar"] },
  ],
};
