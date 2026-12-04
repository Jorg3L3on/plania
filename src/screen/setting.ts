// PLA-I86-11: the one switch between the owner's two screens. "compania" (the default, and what an unset value means)
// keeps every page and the nav exactly as before; "nueva" adds Te toca, Pedir and Producto to the nav, with Compañía one
// click away and Inicio still the home. It lives on owner_profile (one row, id 1) because it is about the owner's
// screen, not one project. Only the owner's screen writes it (src/api/screen.ts refuses a Bearer); no MCP tool reads or
// writes it. Written like setOwnerName (src/owner.ts): outside writeTx, which takes one project.
import { eq, sql } from "drizzle-orm";
import { ownerProfile } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";

export const SCREENS = ["compania", "nueva"] as const;
export type Screen = (typeof SCREENS)[number];
export const SCREEN_DEFAULT: Screen = "compania";

export const isScreen = (v: unknown): v is Screen => (SCREENS as readonly unknown[]).includes(v);

/** The stored choice; anything unset or unknown is Compañía. */
export async function readScreen(db: Q): Promise<Screen> {
  const [row] = await db.select({ screen: ownerProfile.screen }).from(ownerProfile).where(eq(ownerProfile.id, 1)).limit(1);
  return isScreen(row?.screen) ? row.screen : SCREEN_DEFAULT;
}

/** The owner's switch: an upsert of the singleton row that sets only the screen, never the owner's name. */
export async function setScreen(db: Q, screen: Screen): Promise<Screen> {
  await db
    .insert(ownerProfile)
    .values({ id: 1, screen, updatedAt: sql`now()` })
    .onConflictDoUpdate({ target: ownerProfile.id, set: { screen, updatedAt: sql`now()` } });
  return readScreen(db);
}
