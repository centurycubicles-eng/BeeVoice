import crypto from "node:crypto";
import { cookies } from "next/headers";
import { canSee, currentUser } from "@/lib/auth";
import { googleReady, googleStartUrl } from "@/lib/sync";
import { getBrand } from "@/lib/workspace";

export async function GET(req: Request) {
  const user = await currentUser(), brand = Number(new URL(req.url).searchParams.get("brand"));
  if (!user || user.role === "staff" || !canSee(user, brand) || !(await getBrand(brand)) || !googleReady()) return new Response("Not found", { status: 404 });
  // The random value must come back from Google unchanged, which stops anyone else from attaching their calendar.
  const nonce = crypto.randomBytes(24).toString("hex");
  (await cookies()).set("google_connect", `${nonce}.${brand}.${user.id}`, { httpOnly: true, sameSite: "lax", path: "/api/google", maxAge: 600 });
  return new Response(null, { status: 302, headers: { Location: googleStartUrl(nonce) } });
}
