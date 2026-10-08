// Business identity shown on receipts and the app header.
// Edit here (logo support is a planned upgrade).
export const BUSINESS_NAME = "Timsur Farms";
export const BUSINESS_TAGLINE = "Sales & Inventory";
// Keep in sync with src-tauri/tauri.conf.json → version.
export const APP_VERSION = "0.1.21";

// Cloud sync defaults. Overridable per-device via the sync_state table.
// For production, point DEFAULT_API_URL at the deployed worker and provision a
// unique device token (DEFAULT_DEVICE_TOKEN must match the worker's
// SYNC_DEVICE_TOKEN secret). These defaults target local `wrangler dev`.
export const DEFAULT_API_URL = "https://tissue-sync-worker.dextralplayer.workers.dev";
export const DEFAULT_DEVICE_TOKEN = "840669798ac7046bb7ee3e7c9d1eb9fab46bc2beb0fc8cfa";
