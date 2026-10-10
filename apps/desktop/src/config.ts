// Business identity shown on receipts and the app header.
// Edit here (logo support is a planned upgrade).
export const BUSINESS_NAME = "Timsur Farms";
export const BUSINESS_TAGLINE = "Sales & Inventory";
// Keep in sync with src-tauri/tauri.conf.json → version.
export const APP_VERSION = "0.1.26";

// Cloud sync defaults, injected at BUILD TIME from apps/desktop/.env (gitignored)
// so the device token is never committed. VITE_DEVICE_TOKEN must match the
// Worker's SYNC_DEVICE_TOKEN secret. Overridable per-device via the sync_state
// table (Settings). See .env.example.
export const DEFAULT_API_URL =
  import.meta.env.VITE_API_URL ?? "https://tissue-sync-worker.dextralplayer.workers.dev";
export const DEFAULT_DEVICE_TOKEN = import.meta.env.VITE_DEVICE_TOKEN ?? "";
