import Link from "next/link";
import { choosePassword } from "@/app/auth-actions";
import { AuthForm } from "@/components/auth-form";
import { AuthPage } from "@/components/auth-page";
import { readLink } from "@/lib/accounts";
import { getBrand, mainBrand } from "@/lib/workspace";
export const metadata = { title: "Choose your password" };
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params, u = await readLink(token);
  if (!u) return <AuthPage brand={await mainBrand()} title="This link no longer works" note="It has expired or was already used. Ask for a new one."><Link className="link" href="/login">Go to sign in</Link></AuthPage>;
  return <AuthPage brand={(u.brand_id && (await getBrand(u.brand_id))) || (await mainBrand())} title={`Hello, ${u.name.split(" ")[0]}`} note={`Choose a password for ${u.email}.`}><AuthForm action={choosePassword.bind(null, token)} button="Save and sign in" fields={[{ name: "password", label: "Password", type: "password", auto: "new-password", hint: "At least 10 characters." }, { name: "again", label: "Repeat password", type: "password", auto: "new-password" }]} /></AuthPage>;
}
