// Seed the cloud D1 with the admin user and the fixed catalogue, using the
// SAME deterministic ids as the desktop seed (see @tissue/shared id.ts and
// apps/desktop/src/data/seed.ts) so every laptop and the cloud agree.
//
// Usage (from services/sync-worker):
//   node scripts/seed-cloud.mjs > seed-cloud.sql
//   npx wrangler d1 execute tissue_inventory --remote --file seed-cloud.sql
//
// Seeds the default staff (admin + Nanna) and the catalogue. Nanna is seeded
// for FOREIGN KEY integrity only — D1 enforces FKs, so orders/stock_movements
// she creates need her user row to exist; she still can't log into the
// dashboard (that endpoint rejects non-admins). Further salespeople added via
// the Staff screen sync up on their own. Keep helpers in sync with @tissue/shared.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const catalogue = JSON.parse(
  readFileSync(join(here, "../../../apps/desktop/src/data/catalogue.json"), "utf8"),
);

// --- copied from @tissue/shared (keep identical) ---
const LOCATION = "loc_default";
const VAT_BPS = 750;
const LOW_STOCK = 5;
const ITER = 100_000;
const slug = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const seedUserId = (username) => `usr-${slug(username)}`;
const seedProductId = (brand, name) => `prd-${slug(`${brand ?? ""}-${name}`)}`;
const nairaToKobo = (naira) => Math.round(naira * 100);
const toB64 = (b) => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
async function hashPassword(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: ITER, hash: "SHA-256" }, key, 256);
  return `pbkdf2$${ITER}$${toB64(salt)}$${toB64(new Uint8Array(bits))}`;
}

const now = new Date().toISOString();
const q = (v) => (v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const out = [];

// --- default staff (must match apps/desktop/src/data/seed.ts SEED_USERS) ---
const STAFF = [
  { full_name: "Mr. Timchang Gambo", username: "timchang", role: "admin", pin: "4821" },
  { full_name: "Nanna Lipdo", username: "nanna", role: "salesperson", pin: "1750" },
];
for (const u of STAFF) {
  const hash = await hashPassword(u.pin);
  out.push(
    `INSERT OR REPLACE INTO users (id, location_id, full_name, username, role, pin_hash, active, can_approve, created_at, updated_at) VALUES (` +
    [seedUserId(u.username), LOCATION, u.full_name, u.username, u.role, hash, 1, 0, now, now].map(q).join(", ") + `);`,
  );
}

// --- products (opening stock 0, cost 0) ---
for (const item of catalogue) {
  const row = [
    seedProductId(item.supplier, item.name), LOCATION, item.name, item.category || null, null,
    item.supplier || null, item.code || null, item.barcode || null, item.unit_in_bundle ?? null,
    item.rsp != null ? nairaToKobo(item.rsp) : null, VAT_BPS, 0,
    item.bundle_ex_vat != null ? nairaToKobo(item.bundle_ex_vat) : 0, LOW_STOCK, 0, 1, now, now,
  ];
  out.push(
    `INSERT OR REPLACE INTO products (id, location_id, name, category, sku, brand, item_code, barcode, unit_in_bundle, rsp_kobo, vat_rate_bps, cost_price_kobo, sell_price_kobo, low_stock_level, qty_on_hand, active, created_at, updated_at) VALUES (` +
    row.map(q).join(", ") + `);`,
  );
}

process.stdout.write(out.join("\n") + "\n");
