import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { brandOfAgent, canSee, requireUser } from "./auth";
import type { Brand } from "./brand";
import { all, one } from "./db";

const COLS = "id, name, main, color, theme, font, corners, support, powered, logo IS NOT NULL has_logo, updated_at";
export const listBrands = () => all<Brand>(`SELECT ${COLS} FROM brands ORDER BY main DESC, LOWER(name)`);
export const getBrand = (id: number) => one<Brand>(`SELECT ${COLS} FROM brands WHERE id = ?`, id);
export const mainBrand = async () => (await one<Brand>(`SELECT ${COLS} FROM brands WHERE main = 1`))!;

/**
 * Who is signed in and which customer they are viewing. Every page calls this itself, because layouts do not re-run on navigation.
 * Owners choose a customer or see all. Everyone else is fixed to their own customer, whatever their cookies say.
 */
export async function workspace(need: "any" | "manager" | "owner" = "any") {
  const user = await requireUser(), owner = user.role === "owner", manager = user.role !== "staff";
  if ((need === "owner" && !owner) || (need === "manager" && !manager)) notFound();
  const chosen = owner ? Number((await cookies()).get("workspace")?.value) : user.brand_id!;
  const brand = (chosen && (await getBrand(chosen))) || (owner ? await mainBrand() : undefined);
  if (!brand) notFound();
  const everything = owner && !!brand.main;
  // brand.id comes from the database as an integer, so it is safe inside SQL.
  const inScope = (column: string) => (everything ? "1=1" : `${column} IN (SELECT id FROM agents WHERE brand_id = ${Number(brand.id)})`);
  const owns = async (agentId: number) => { const b = await brandOfAgent(agentId); return b !== undefined && canSee(user, b) && (everything || b === brand.id); };
  return { user, owner, manager, brand, all: everything, inScope, owns };
}
