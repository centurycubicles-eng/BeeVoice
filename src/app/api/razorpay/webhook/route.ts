import { confirmWebhook } from "@/lib/billing";
export async function POST(req: Request) {
  const raw = await req.text();
  return (await confirmWebhook(raw, req.headers.get("x-razorpay-signature") ?? "")) ? new Response(null, { status: 204 }) : new Response("Forbidden", { status: 403 });
}
