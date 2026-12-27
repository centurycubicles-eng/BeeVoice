import Link from "next/link";
import { redirect } from "next/navigation";
import { signIn } from "@/app/auth-actions";
import { AuthForm } from "@/components/auth-form";
import { AuthPage } from "@/components/auth-page";
import { noUsersYet } from "@/lib/accounts";
import { currentUser } from "@/lib/auth";
import { one } from "@/lib/db";
import { emailReady } from "@/lib/email";
import { getBrand, mainBrand } from "@/lib/workspace";
export default async function Page({ searchParams }: { searchParams: Promise<{ for?: string }> }) {
  if (await noUsersYet()) redirect("/setup");
  if (await currentUser()) redirect("/");
  const code = (await searchParams).for, id = typeof code === "string" ? (await one<{ id: number }>("SELECT id FROM brands WHERE login_code = ?", code))?.id : undefined;
  return <AuthPage brand={(id && (await getBrand(id))) || (await mainBrand())} title="Welcome back"><AuthForm action={signIn} button="Sign in" fields={[{ name: "email", label: "Email", type: "email", auto: "username" }, { name: "password", label: "Password", type: "password", auto: "current-password" }]} /><p className="mt-6 text-mute">{emailReady() ? <Link className="link" href={`/forgot${id ? `?for=${code}` : ""}`}>Forgot your password?</Link> : "Forgot your password? Ask your manager for a new link."}</p></AuthPage>;
}
