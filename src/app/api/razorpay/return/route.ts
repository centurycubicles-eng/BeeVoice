import { confirmReturn } from "@/lib/billing";
export async function GET(req: Request) {
  const id = await confirmReturn(new URL(req.url).searchParams);
  return new Response(null, { status: 302, headers: { Location: id ? `/billing/${id}` : "/billing" } });
}
