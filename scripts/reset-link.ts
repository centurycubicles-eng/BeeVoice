import { cleanEmail, newLink, type User } from "../src/lib/accounts";
import { one } from "../src/lib/db";
// For an owner who is locked out. Running this needs access to the computer that holds the database.
const u = one<User>("SELECT * FROM users WHERE email = ? AND role = 'owner'", cleanEmail(process.argv[2] ?? ""));
if (!u) { console.error("No owner account uses that email address."); process.exit(1); }
console.log(`Open this path on your BeeVoice address within 24 hours to choose a new password:\n/welcome/${newLink(u, u.id)}`);
