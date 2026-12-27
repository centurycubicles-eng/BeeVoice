import { cookies } from "next/headers";
import { canSee, currentUser } from "@/lib/auth";
import { sameText } from "@/lib/secrets";
import { connectGoogle } from "@/lib/sync";

const back = (q: string) => new Response(null, { status: 302, headers: { Location: `/connections?google=${encodeURIComponent(q)}` } });
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams, jar = await cookies(), [nonce, brand, uid] = (jar.get("google_connect")?.value ?? "").split("."), user = await currentUser();
  jar.delete({ name: "google_connect", path: "/api/google" });
  if (!user || user.role === "staff" || String(user.id) !== uid || !canSee(user, Number(brand)) || !sameText(nonce ?? "", q.get("state") ?? "")) return new Response("This connection link has expired. Go back and connect again.", { status: 403 });
  if (!q.get("code")) return back("Google wasn't connected.");
  try { await connectGoogle(Number(brand), q.get("code")!); return back("ok"); } catch (e) { return back((e as Error).message.slice(0, 200)); }
}
