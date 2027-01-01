/**
 * Get back in when nobody can: give an account a new temporary password from the server itself.
 *
 *   npm run reset-password -- admin@school.com
 *
 * It signs the account out everywhere and is recorded in the activity log. Normally the principal
 * resets passwords under Users & access; this is for the principal's own account.
 */
import "dotenv/config";
import { randomInt } from "node:crypto";
import { fileURLToPath } from "node:url";
import bcrypt from "bcrypt";
import pool from "../db/pool.js";
import { audit } from "../lib/audit.js";

// No 0/O, 1/l/I look-alikes: it will be read out or typed from paper.
const CHARS = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const temporaryPassword = () => Array.from({ length: 12 }, () => CHARS[randomInt(CHARS.length)]).join("");

export async function resetPassword(email) {
  const [[user]] = await pool.execute("SELECT id, username, role, is_active FROM users WHERE email = ?", [
    String(email).trim().toLowerCase(),
  ]);
  if (!user) throw new Error(`No account with the email ${email}`);
  const password = temporaryPassword();
  await pool.execute("UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?", [
    await bcrypt.hash(password, 10),
    user.id,
  ]);
  await audit(null, "user.password_reset_cli", { entityType: "user", entityId: user.id });
  return { ...user, password };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const email = process.argv[2];
  try {
    if (!email) throw new Error("Usage: npm run reset-password -- person@school.com");
    const user = await resetPassword(email);
    console.log(`New temporary password for ${user.username} (${user.role}): ${user.password}`);
    console.log("Change it under My account after signing in.");
    if (!user.is_active) console.log("Note: this account is deactivated, so it still can't sign in.");
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
