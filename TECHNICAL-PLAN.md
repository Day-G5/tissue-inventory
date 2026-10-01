# Technical Plan — Sales & Inventory Management System

**Companion to:** [BRIEF.md](BRIEF.md)
**Status:** Draft v1 — internal engineering plan (may change after client feedback)
**Last updated:** 1 October 2026

> This is the developer-facing design doc. It turns the brief into concrete architecture, a database schema, a sync strategy, and a build plan. It is written so we can start coding the moment the brief is approved.

---

## 1. Design principles

1. **Offline-first.** The shop app is fully usable with no internet. The network is a background convenience, never a dependency for making a sale.
2. **Append-only truth for transactions.** Sales and stock movements are immutable events. We never edit or delete them — corrections are new events. This makes sync conflict-free and gives us a perfect audit trail "for free".
3. **The cloud is a mirror + reporting layer.** The desktop app is the source of truth for the shop's activity; the cloud receives a copy and serves the admin. The admin owns the product catalogue and staff accounts, which flow back down.
4. **Keep v1 small and cheap.** Free tiers only. No feature that isn't in the brief's v1 scope.
5. **Build for single-location now, schema-ready for multi-location later.** Every core table carries a `location_id` from day one even though v1 uses a single fixed value.

---

## 2. Architecture

```
            SHOP PC (offline-capable)                     CLOUDFLARE (free tier)                 ADMIN (any device)
 ┌───────────────────────────────────────┐          ┌──────────────────────────────┐        ┌────────────────────────┐
 │  Desktop App  (Tauri + React)          │          │  Sync Worker                  │        │  Admin Dashboard        │
 │  ┌─────────────────────────────────┐   │  push    │  (Cloudflare Workers, API)    │  HTTPS │  (React SPA on Pages)   │
 │  │ UI: Sell / Stock-in / Lookup    │   │ ───────▶ │   /sync/push  (events up)     │ ◀────▶ │  reports, staff, catalog│
 │  └─────────────────────────────────┘   │  pull     │   /sync/pull  (catalog down)  │        └────────────────────────┘
 │  ┌─────────────────────────────────┐   │ ◀─────── │   /auth, /reports (read)      │
 │  │ Local SQLite (source of truth)  │   │          └──────────────┬───────────────┘
 │  │  + outbox (unsynced events)     │   │                         │
 │  └─────────────────────────────────┘   │                  ┌──────▼───────┐
 │  Background sync loop (interval + on    │                  │  D1 database  │  (cloud mirror + reporting)
 │  reconnect). Secure device token.       │                  │  (SQLite)     │
 └───────────────────────────────────────┘                  └──────────────┘
```

**Data flow summary**
- **Up (shop → cloud):** sales, sale items, stock movements, and local audit entries — append-only events, pushed in batches.
- **Down (cloud → shop):** product catalogue changes, staff accounts, prices, low-stock thresholds, and app config.
- **Admin reads** live data straight from D1 via the Worker's read API.

---

## 3. Technology choices

| Area | Choice | Notes |
|---|---|---|
| Desktop shell | **Tauri 2.x** | Small installer (~3–10 MB), native Windows app, built-in updater, secure storage. Lighter than Electron. |
| Desktop UI | **React + TypeScript + Vite** | Shared component style with the admin app. |
| Styling | **Tailwind CSS** | Fast, consistent, no heavy UI framework. |
| Local DB | **SQLite** via `tauri-plugin-sql` (SQLx) | Reliable local store; same engine as D1 so schemas stay aligned. |
| Cloud API | **Cloudflare Workers** (TypeScript, Hono router) | Generous free tier; one small API surface for sync + reports + auth. |
| Cloud DB | **Cloudflare D1** (SQLite) | Free tier; mirrors the shop data for the admin. |
| Admin app | **React + Vite SPA** on **Cloudflare Pages** | Free static hosting, global, instant updates on push. |
| Auth | **Worker-issued JWT** (admin) + **device token** (desktop) + **local PIN/password** (salesperson offline login) | See §6. |
| Validation / types | **Zod** schemas in a shared package | One definition of the sync payload shape, used by desktop, worker, and admin. |
| Receipts | HTML template → **print / save-as-PDF** via Tauri | No thermal printer in v1 (per brief assumption). |

**Free-tier headroom (one shop):** Workers 100k req/day, D1 ~100k writes/day + 5 GB, Pages unlimited static. A busy single shop is orders of magnitude under these limits.

---

## 4. Repository structure

Monorepo with **pnpm workspaces** so shared types are a single source of truth.

```
Tissue-Inventory/
├─ apps/
│  ├─ desktop/            # Tauri + React shop app (Sell / Stock-in / Lookup)
│  │  ├─ src/             # React UI
│  │  └─ src-tauri/       # Rust shell, SQLite plugin, sync loop, secure storage
│  └─ admin/              # React SPA → Cloudflare Pages
├─ services/
│  └─ sync-worker/        # Cloudflare Worker (Hono) + D1 bindings + migrations
├─ packages/
│  ├─ shared/             # Zod schemas, TS types, sync protocol, constants
│  └─ db/                 # Canonical SQL migrations (local + D1 share the shape)
├─ docs/                  # (this plan, API notes, user guide)
├─ BRIEF.md
└─ TECHNICAL-PLAN.md
```

---

## 5. Data model

> **Update (1 Oct 2026):** following client feedback, the `sales`/`sale_items`
> tables were replaced by `orders`/`order_items` with a `status`
> (`pending` → `released` → `cancelled`). An order is raised (pending, receipt
> printed for approval), then **released** — release is the sale: it writes the
> `sale` stock movements, decrements inventory, and is the only point that syncs
> up. The canonical schema is in `packages/db/migrations/0001_init.sql`.

Shared shape across local SQLite and cloud D1. IDs are **UUIDv7** (sortable, generated offline — no central counter needed). Money stored as **integer kobo** (avoid float rounding). Timestamps are **UTC ISO-8601**.

### 5.1 Core tables

```sql
-- Staff / users (admin-owned; synced down to the shop for offline login)
users (
  id            TEXT PRIMARY KEY,        -- uuid
  location_id   TEXT NOT NULL,
  full_name     TEXT NOT NULL,
  username      TEXT NOT NULL UNIQUE,
  role          TEXT NOT NULL,           -- 'admin' | 'salesperson'
  pin_hash      TEXT NOT NULL,           -- argon2/bcrypt; enables offline login
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

-- Product catalogue (admin-owned; flows cloud -> shop)
products (
  id                TEXT PRIMARY KEY,
  location_id       TEXT NOT NULL,
  name              TEXT NOT NULL,
  category          TEXT,
  sku               TEXT,                -- optional code (room for barcodes later)
  cost_price_kobo   INTEGER NOT NULL DEFAULT 0,
  sell_price_kobo   INTEGER NOT NULL DEFAULT 0,
  low_stock_level   INTEGER NOT NULL DEFAULT 0,
  qty_on_hand       INTEGER NOT NULL DEFAULT 0,  -- cached; maintained on each movement
  active            INTEGER NOT NULL DEFAULT 1,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

-- Stock movements: APPEND-ONLY event log (the heart of the system)
stock_movements (
  id            TEXT PRIMARY KEY,
  location_id   TEXT NOT NULL,
  product_id    TEXT NOT NULL,
  type          TEXT NOT NULL,           -- 'in' | 'out' | 'sale'
  qty_delta     INTEGER NOT NULL,        -- +n for 'in', -n for 'out'/'sale'
  unit_cost_kobo  INTEGER,               -- for 'in' (what we paid)
  reason        TEXT,                    -- for 'out': damage/return/correction/etc.
  sale_id       TEXT,                    -- set when type='sale'
  user_id       TEXT NOT NULL,           -- WHO did it (accountability)
  created_at    TEXT NOT NULL,           -- WHEN
  FOREIGN KEY (product_id) REFERENCES products(id)
);

-- Sales (append-only)
sales (
  id              TEXT PRIMARY KEY,
  location_id     TEXT NOT NULL,
  user_id         TEXT NOT NULL,         -- who sold
  total_kobo      INTEGER NOT NULL,
  payment_method  TEXT,                  -- 'cash' | 'transfer' (label only in v1)
  note            TEXT,
  created_at      TEXT NOT NULL,
  receipt_no      TEXT NOT NULL          -- human-friendly per-location sequence
);

sale_items (
  id            TEXT PRIMARY KEY,
  sale_id       TEXT NOT NULL,
  product_id    TEXT NOT NULL,
  qty           INTEGER NOT NULL,
  unit_price_kobo INTEGER NOT NULL,      -- price at time of sale (snapshot)
  line_total_kobo INTEGER NOT NULL,
  FOREIGN KEY (sale_id) REFERENCES sales(id)
);

-- Audit log: key actions for accountability (append-only)
audit_log (
  id          TEXT PRIMARY KEY,
  location_id TEXT NOT NULL,
  user_id     TEXT,
  action      TEXT NOT NULL,             -- e.g. 'sale.create','stock.in','price.change'
  entity      TEXT,                      -- table/record affected
  detail      TEXT,                      -- JSON snapshot / before-after
  created_at  TEXT NOT NULL
);
```

### 5.2 Sync bookkeeping (local only)

```sql
-- Outbox: events waiting to be pushed to the cloud
sync_outbox (
  id           TEXT PRIMARY KEY,         -- same uuid as the source record
  entity       TEXT NOT NULL,            -- 'sale' | 'sale_item' | 'stock_movement' | 'audit'
  payload      TEXT NOT NULL,            -- JSON of the row
  created_at   TEXT NOT NULL,
  attempts     INTEGER NOT NULL DEFAULT 0
);

-- Last successful pull watermark, device token, etc.
sync_state (
  key   TEXT PRIMARY KEY,                -- 'last_pull_at','device_token', ...
  value TEXT
);
```

### 5.3 Why this shape is conflict-free
- **Transactions are immutable + UUID-keyed.** Pushing the same event twice is a harmless upsert (idempotent). Nothing on the cloud ever contradicts the shop.
- **Inventory is both cached and derivable.** `products.qty_on_hand` is updated locally in the same DB transaction as each movement for instant reads; the cloud can always **recompute** on-hand from `stock_movements` as the integrity check, and reports use the movement log directly.
- **Catalogue is admin-owned, single-writer.** Price/threshold changes come from the admin only, so cloud → shop is last-write-wins on `updated_at` with no real contention.

---

## 6. Authentication & security

| Actor | How they authenticate | Where secrets live |
|---|---|---|
| **Salesperson (offline)** | Username + PIN/password, checked against `users.pin_hash` in local SQLite | Hash only; never plaintext. Argon2id. |
| **Admin (dashboard)** | Email + password → Worker verifies → issues short-lived **JWT** (refresh on activity) | Password hash in D1; JWT signed with a Worker secret. |
| **Desktop ↔ cloud sync** | A per-device **token** issued once during setup, sent as a bearer header | Stored in OS secure storage via Tauri (not in the DB/plain file). |

- All cloud traffic over **HTTPS** (Workers are TLS-only).
- Role-based access enforced on **both** the UI and the Worker API (never trust the client).
- Staff are created by the admin → synced down with their hashed PIN so they can log in offline.
- Rate-limiting and input validation (Zod) on every Worker endpoint.

---

## 7. Sync protocol (v1)

A small, robust loop. Runs on an **interval (default 30–60 s)** and **immediately on reconnect**, with exponential backoff on failure.

**Push (shop → cloud)** — `POST /sync/push`
1. Read a batch (e.g. 200) from `sync_outbox`, oldest first.
2. Send `{ device_token, events: [...] }`.
3. Worker validates, **upserts by UUID** into D1 (idempotent), writes an audit mirror.
4. On `200 { accepted: [ids] }`, delete those rows from the outbox.
5. On failure, increment `attempts`, back off, retry later. Nothing is lost.

**Pull (cloud → shop)** — `GET /sync/pull?since=<watermark>`
1. Worker returns catalogue + staff rows changed since the watermark.
2. Desktop upserts them (last-write-wins on `updated_at`), recomputes any affected `qty_on_hand` display, advances the watermark.

**Guarantees:** at-least-once delivery + idempotent upserts = **effectively-once**. Safe across crashes, power loss, and flaky connections.

---

## 8. Key screens & flows

**Desktop (salesperson)**
- **Login** (offline PIN).
- **Sell mode:** search/scan-free pick products → cart → total → choose payment label → confirm → **receipt** (print or save/share PDF). Stock auto-decrements; a `sale` + `sale_items` + `stock_movements(type='sale')` are written in one transaction.
- **Stock-in (data-entry) mode:** pick product (or add new if permitted) → qty + cost → save → `stock_movements(type='in')`.
- **Stock-out:** pick product → qty + reason → save → `stock_movements(type='out')`.
- **Lookup:** quick stock/price check; low-stock highlights.

**Admin (web)**
- **Dashboard:** today/period sales, revenue, low-stock alerts.
- **Reports:** sales by range; best/worst sellers (qty & revenue); staff performance; full stock ledger; inventory on-hand; revenue/cost/margin snapshot.
- **Catalogue:** manage products, prices, thresholds.
- **Staff:** create/deactivate accounts, set roles.
- **Activity log:** audit trail.

---

## 9. Build, deployment & updates

| Component | Build | Deploy | Updates |
|---|---|---|---|
| Desktop app | `tauri build` → `.msi`/`.exe` | Hand to the shop PC (or signed installer link) | Tauri auto-updater checks a small manifest |
| Sync Worker | `wrangler deploy` | Cloudflare Workers | Push to deploy |
| D1 database | `wrangler d1 migrations apply` | Cloudflare D1 | Versioned SQL migrations |
| Admin SPA | `vite build` | Cloudflare Pages | Auto-deploy on git push |

> **Note:** deploying to Cloudflare will require authorizing the Cloudflare connection when we reach that step — not needed during local development.

---

## 10. Milestone → task breakdown

Maps to the brief's timeline (§8 of BRIEF.md).

- **M1 — Setup & design**
  - Monorepo + pnpm workspaces; shared `packages/shared` (Zod schemas) and `packages/db` (migrations).
  - Tauri app scaffold + local SQLite with the schema in §5.
  - Admin SPA scaffold; Worker scaffold with D1 binding.
- **M2 — Shop app core**
  - Product list, stock-in, stock-out.
  - Sell flow + receipt (print/PDF), transactional stock decrement.
  - Offline login; local audit entries.
- **M3 — Cloud & sync**
  - Worker `/auth`, `/sync/push`, `/sync/pull`; D1 upserts; device-token setup.
  - Desktop background sync loop (interval + reconnect + backoff + outbox).
- **M4 — Admin dashboard**
  - Auth + role-gated API reads.
  - Reports: sales, best/worst sellers, staff performance, stock ledger, inventory, margin snapshot; low-stock alerts.
- **M5 — Testing & handover**
  - Offline/online sync edge cases, power-loss safety, data-integrity checks (cached vs recomputed on-hand).
  - User guide (2–4 pages), deployment, walkthrough.

---

## 11. Open technical questions / risks

1. **Receipt format & branding** — business name/logo on receipts? (also raised in BRIEF §13). Affects the receipt template.
2. **Number of concurrent salespeople on the one PC** — single shared login session with a per-sale "who is selling" picker, or separate OS-level app sessions? Leaning toward a quick user-switch on the sell screen.
3. **Starting inventory load** — bulk import from a spreadsheet (CSV) vs. manual entry during setup. A small CSV importer in stock-in is cheap and worth it.
4. **Installer signing** — unsigned installers trigger Windows SmartScreen warnings. For v1 we can document "More info → Run anyway"; code-signing is a future paid add-on.
5. **Backups** — D1 is the cloud copy; we should also add a one-click **local SQLite export** for the shop's own backup.

---

## 12. Immediate next steps (on brief approval)

1. Confirm the open questions in §11 (and BRIEF §13) with the client.
2. Initialize git + the monorepo skeleton (§4).
3. Write `packages/db` migrations and `packages/shared` schemas (§5).
4. Stand up the Tauri app with local SQLite and the Sell + Stock-in flows (M2).

> Nothing here is committed in code yet — this plan is for review. Say the word and I'll scaffold the monorepo (§4) and the database migrations (§5) as the first coding step.
