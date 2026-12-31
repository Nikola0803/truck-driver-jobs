/**
 * Change a user's password on the server, without the web app:
 *   npm run user:set-password -- admin@truckdriverjobs.co
 *
 * Asks for the new password twice (nothing is shown while you type) and
 * stores only its bcrypt hash. Use this to replace the old published admin
 * password, which the login now refuses.
 */
import "./loadEnv.js";
import { db } from "./db.js";
import bcrypt from "bcryptjs";
import { isPublicPassword } from "./auth.js";

const email = (process.argv[2] ?? "").trim().toLowerCase();
if (!email) {
  console.error("Usage: npm run user:set-password -- <email>");
  process.exit(1);
}

const user = db.prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: string } | undefined;
if (!user) {
  console.error(`No user with email ${email}`);
  process.exit(1);
}

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    process.stdout.write(question);
    let value = "";
    if (!stdin.isTTY) {
      // Piped input: read one line.
      let buf = "";
      stdin.setEncoding("utf-8");
      stdin.on("data", (d) => { buf += d; });
      stdin.on("end", () => resolve(buf.split(/\r?\n/)[0] ?? ""));
      return;
    }
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf-8");
    const onData = (ch: string) => {
      for (const c of ch) {
        if (c === "\r" || c === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (c === "\u0003") { process.stdout.write("\n"); process.exit(130); }
        if (c === "\u007f" || c === "\b") { value = value.slice(0, -1); continue; }
        value += c;
      }
    };
    stdin.on("data", onData);
  });
}

const first = await askHidden("New password: ");
if (first.length < 12) { console.error("Use at least 12 characters."); process.exit(1); }
if (isPublicPassword(first)) { console.error("That password is published in the repo. Pick another."); process.exit(1); }
if (process.stdin.isTTY) {
  const second = await askHidden("Repeat it: ");
  if (second !== first) { console.error("The two entries don't match."); process.exit(1); }
}

const hash = await bcrypt.hash(first, 10);
db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hash, user.id);
console.log(`✅ Password changed for ${email}`);
process.exit(0);
