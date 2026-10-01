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

Desktop app (M2) implemented: staff login, order → print-for-approval → release-stock flow,
stock-in, editable products/prices, and daily sales + stock-balance reports. Seeded with the two
staff accounts and sample products. Next: the background sync loop (M3) and admin reports (M4).
