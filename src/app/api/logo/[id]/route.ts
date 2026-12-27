import { canSee, currentUser } from "@/lib/auth";
import { one } from "@/lib/db";
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id), user = await currentUser();
  if (!user || !canSee(user, id)) return new Response(null, { status: 404 });
  const b = one<{ logo: Buffer | null; logo_type: string }>("SELECT logo, logo_type FROM brands WHERE id = ?", id);
  if (!b?.logo) return new Response(null, { status: 404 });
  // An uploaded SVG can contain scripts; the sandbox stops them if the file is opened directly.
  return new Response(new Uint8Array(b.logo), { headers: { "Content-Type": b.logo_type, "Cache-Control": "private, max-age=31536000", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" } });
}
