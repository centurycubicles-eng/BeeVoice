import Link from "next/link";
import { redirect } from "next/navigation";
import { forgotPassword } from "@/app/auth-actions";
import { AuthForm } from "@/components/auth-form";
import { AuthPage } from "@/components/auth-page";
import { noUsersYet } from "@/lib/accounts";
import { one } from "@/lib/db";
import { emailReady } from "@/lib/email";
import { getBrand, mainBrand } from "@/lib/workspace";
export const metadata = { title: "Forgot your password" };
export default async function Page({ searchParams }: { searchParams: Promise<{ for?: string }> }) {
  if (await noUsersYet()) redirect("/setup");
  if (!emailReady()) redirect("/login");
  const code = (await searchParams).for, id = typeof code === "string" ? (await one<{ id: number }>("SELECT id FROM brands WHERE login_code = ?", code))?.id : undefined;
  return <AuthPage brand={(id && (await getBrand(id))) || (await mainBrand())} title="Forgot your password?" note="We'll email you a link to choose a new one."><AuthForm action={forgotPassword} button="Email me a link" fields={[{ name: "email", label: "Email", type: "email", auto: "username" }]} /><p className="mt-6"><Link className="link" href={`/login${id ? `?for=${code}` : ""}`}>Back to sign in</Link></p></AuthPage>;
}
