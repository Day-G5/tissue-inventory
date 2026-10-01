// Business identity shown on receipts and the app header.
// Edit here (logo support is a planned upgrade).
export const BUSINESS_NAME = "Timsur Farms";
export const BUSINESS_TAGLINE = "Sales & Inventory";

// Cloud sync defaults. Overridable per-device via the sync_state table.
// For production, point DEFAULT_API_URL at the deployed worker and provision a
// unique device token (DEFAULT_DEVICE_TOKEN must match the worker's
// SYNC_DEVICE_TOKEN secret). These defaults target local `wrangler dev`.
export const DEFAULT_API_URL = "http://localhost:8787";
export const DEFAULT_DEVICE_TOKEN = "dev-device-token";
