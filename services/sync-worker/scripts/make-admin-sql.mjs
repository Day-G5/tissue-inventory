// Emit SQL to create/replace an admin user, with a PBKDF2 hash matching
// @tissue/shared's verifyPassword. Usage:
//   node scripts/make-admin-sql.mjs <username> <password> "<Full Name>" > admin.sql
// Then apply with:  wrangler d1 execute tissue_inventory --remote --file admin.sql
import { randomUUID } from "node:crypto";

const [username, password, fullName] = process.argv.slice(2);
if (!username || !password || !fullName) {
  console.error('Usage: make-admin-sql.mjs <username> <password> "<Full Name>"');
  process.exit(1);
}

const ITER = 100_000;
function toB64(b) { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); }
async function hashPassword(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: ITER, hash: "SHA-256" }, key, 256);
  return `pbkdf2$${ITER}$${toB64(salt)}$${toB64(new Uint8Array(bits))}`;
}

const now = new Date().toISOString();
const id = randomUUID();
const hash = await hashPassword(password);
const esc = (s) => s.replace(/'/g, "''");
process.stdout.write(
  `INSERT OR REPLACE INTO users (id, location_id, full_name, username, role, pin_hash, active, created_at, updated_at)\n` +
  `VALUES ('${id}', 'loc_default', '${esc(fullName)}', '${esc(username)}', 'admin', '${hash}', 1, '${now}', '${now}');\n`,
);
