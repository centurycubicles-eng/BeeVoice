import { billFinishedMonths } from "@/lib/billing";
import { closeStaleCalls } from "@/lib/calls";
import { resumeEmails, runEmails } from "@/lib/email";
import { sameText } from "@/lib/secrets";
import { refreshAllBusy, resumeJobs, runJobs } from "@/lib/sync";

export const maxDuration = 60;

/** Runs background sync, email, calendar refresh, billing, and stale-call cleanup on Vercel Schedules. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !sameText(auth, `Bearer ${secret}`)) {
    return new Response("Unauthorized", { status: 401 });
  }
  const results: Record<string, string> = {};
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      results[name] = "ok";
    } catch (e) {
      console.error(`Cron ${name}:`, (e as Error).message);
      results[name] = (e as Error).message;
    }
  };
  await step("resumeJobs", resumeJobs);
  await step("runJobs", runJobs);
  await step("resumeEmails", resumeEmails);
  await step("runEmails", runEmails);
  await step("refreshAllBusy", refreshAllBusy);
  await step("billFinishedMonths", billFinishedMonths);
  await step("closeStaleCalls", closeStaleCalls);
  return Response.json({ ok: true, results });
}
