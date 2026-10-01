# Tissue Inventory — Sales & Inventory Management System

Offline-first sales & inventory system for a single-location retail business.

- **Desktop app** (`apps/desktop`) — Tauri + React. Salesperson / data-entry tool. Works fully offline, syncs to the cloud in the background.
- **Sync worker** (`services/sync-worker`) — Cloudflare Worker (Hono) + D1. Receives shop data, serves the admin.
- **Admin dashboard** (`apps/admin`) — React SPA on Cloudflare Pages. Remote reports & management.
- **Shared** (`packages/shared`) — Zod schemas, types, sync protocol (one source of truth).
- **DB** (`packages/db`) — canonical SQL migrations (local SQLite + cloud D1 share the shape).

See [BRIEF.md](BRIEF.md) for the project brief and [TECHNICAL-PLAN.md](TECHNICAL-PLAN.md) for the architecture & data model.

## Prerequisites

| Tool | Needed for | Install |
|---|---|---|
| Node.js ≥ 20 | everything | https://nodejs.org |
| pnpm | package manager | `npm install -g pnpm` |
| Rust + Cargo | **building the desktop app** | https://rustup.rs |
| Wrangler | deploying the worker/D1 | used via `npx wrangler` (no global install) |

> The React frontends (admin, and the desktop UI in a browser) run with just Node + pnpm. Rust is only required to compile the native desktop app.

## Getting started

```bash
pnpm install

# Admin dashboard (browser)
pnpm dev:admin

# Sync worker (local, with a local D1)
pnpm dev:worker

# Desktop UI in the browser (no Rust needed for UI work)
pnpm dev:desktop

# Desktop as a native app (needs Rust)
pnpm --filter @tissue/desktop tauri dev
```

## Workspace layout

```
apps/
  desktop/   Tauri + React shop app
  admin/     React SPA (Cloudflare Pages)
services/
  sync-worker/  Cloudflare Worker + D1
packages/
  shared/    Zod schemas + types + sync protocol
  db/        SQL migrations (source of truth for both DBs)
```

## Status

Implemented and verified locally:
- **Desktop app (M2):** staff login, order → print-for-approval → release-stock flow, stock-in,
  editable products/prices, daily sales + stock-balance reports, seeded staff + sample products.
- **Sync (M3):** background push of the outbox to the cloud + catalogue pull, with a status badge.
- **Admin dashboard (M4):** remote login + daily sales, top products, and stock-balance reports.
- **Hardening (M5):** stock-out (damage/returns/corrections), one-click local JSON backup to
  Downloads, a Vitest suite for money/totals/ID/hashing, and a user guide ([USER-GUIDE.md](USER-GUIDE.md)).

The native desktop shell compiles with Rust (`cargo check`), and the cloud path (push → reports)
is verified end-to-end against a local D1 via `wrangler dev`.

### Live demo (Cloudflare)
- Admin dashboard: https://tissue-admin.pages.dev
- Sync worker API: https://tissue-sync-worker.dextralplayer.workers.dev
- Admin login for the demo is in `DEMO-CREDENTIALS.txt` (gitignored). Seeded with sample
  products and a few released orders. Point the shop laptop at this worker by setting
  `api_url` + `device_token` in its `sync_state` (or the `DEFAULT_*` values in `apps/desktop/src/config.ts`).

### Local cloud dev (no Cloudflare account needed)
```bash
cd services/sync-worker
# .dev.vars holds JWT_SECRET + SYNC_DEVICE_TOKEN for local dev (gitignored)
npx wrangler d1 migrations apply tissue_inventory --local
npx wrangler dev            # worker on :8787 with a local D1
pnpm --filter @tissue/admin dev   # admin on :5174
```

Next: deploy to Cloudflare (needs account authorization) and M5 — testing, user guide & handover.
