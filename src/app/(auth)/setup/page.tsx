import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { setUp } from "@/app/auth-actions";
import { AuthForm, type Field } from "@/components/auth-form";
import { AuthPage } from "@/components/auth-page";
import { noUsersYet } from "@/lib/accounts";
import { isLocalHost } from "@/lib/setup";
import { mainBrand } from "@/lib/workspace";
export const metadata = { title: "Create the owner account" };
export default async function Page() {
  if (!(await noUsersYet())) redirect("/login");
  const code = !!process.env.SETUP_CODE;
  if (!code && !isLocalHost((await headers()).get("host"))) return <AuthPage brand={await mainBrand()} title="Not set up yet" note="Open BeeVoice on the computer it runs on to create the owner account, or set SETUP_CODE on the server."><span /></AuthPage>;
  const fields: Field[] = [...(code ? [{ name: "code", label: "Setup code", type: "password", auto: "off" }] : []), { name: "name", label: "Your name", auto: "name" }, { name: "email", label: "Email", type: "email", auto: "username" }, { name: "password", label: "Password", type: "password", auto: "new-password", hint: "At least 10 characters." }, { name: "again", label: "Repeat password", type: "password", auto: "new-password" }];
  return <AuthPage brand={await mainBrand()} title="Create your owner account" note="You'll be able to see every customer and invite their teams."><AuthForm action={setUp} button="Create account" fields={fields} /></AuthPage>;
}
