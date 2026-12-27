import { changePassword, signOut, signOutOthers } from "@/app/auth-actions";
import { AuthForm } from "@/components/auth-form";
import { Head } from "@/components/ui";
import { ROLES } from "@/lib/accounts";
import { workspace } from "@/lib/workspace";
export const metadata = { title: "Your account" };
export default async function Page() {
  const { user } = await workspace();
  return <><Head title={user.name} note={`${user.email}. ${ROLES[user.role].label}.`}><form action={signOut}><button className="btn">Sign out</button></form></Head>
    <div className="grid items-start gap-3 lg:grid-cols-2"><section className="sheet p-6"><h2 className="mb-5">Change password</h2><AuthForm action={changePassword} button="Change password" fields={[{ name: "current", label: "Current password", type: "password", auto: "current-password" }, { name: "password", label: "New password", type: "password", auto: "new-password", hint: "At least 10 characters." }, { name: "again", label: "Repeat new password", type: "password", auto: "new-password" }]} /></section>
      <section className="sheet p-6"><h2>Other devices</h2><p className="mt-1 mb-5 text-mute">Signs you out everywhere except here.</p><form action={signOutOthers}><button className="btn">Sign out other devices</button></form></section></div></>;
}
