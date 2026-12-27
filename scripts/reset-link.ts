import { cleanEmail, newLink, type User } from "../src/lib/accounts";
import { one } from "../src/lib/db";

// For an owner who is locked out. Running this needs access to the database.
async function main() {
  const u = await one<User>("SELECT * FROM users WHERE email = ? AND role = 'owner'", cleanEmail(process.argv[2] ?? ""));
  if (!u) { console.error("No owner account uses that email address."); process.exit(1); }
  console.log(`Open this path on your BeeVoice address within 24 hours to choose a new password:\n/welcome/${await newLink(u, u.id)}`);
}
void main().catch((e) => { console.error(e); process.exit(1); });
