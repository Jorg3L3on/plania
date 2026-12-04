// PLA-I86-7 (fork PLA-I3-18): Producto's map, read only. GET /api/screen/producto derives it on every call
// (src/screen/producto.ts); nothing here writes. Mounted under /api/screen behind the session cookie, like every screen
// route; a Bearer never reaches it. Its own file so the new screen's routes (PLA-I86-11) mount beside it.
import { Hono } from "hono";
import { withDb } from "../db/client.js";
import { productMap } from "../screen/producto.js";

export const productoRoutes = new Hono();

productoRoutes.get("/producto", async (c) => c.json(await withDb((db) => productMap(db))));
