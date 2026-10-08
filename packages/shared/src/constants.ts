/** Fixed location id for v1 (single shop). Schema is multi-location-ready. */
export const DEFAULT_LOCATION_ID = "loc_default";

export const ROLES = ["admin", "salesperson"] as const;
export type Role = (typeof ROLES)[number];

export const MOVEMENT_TYPES = ["in", "out", "sale"] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export const PAYMENT_METHODS = ["cash", "transfer", "pos"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const ORDER_STATUSES = ["pending", "released", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Entities carried in the sync outbox / push payload (dependency order). */
export const SYNC_ENTITIES = [
  "user",
  "product",
  "order",
  "order_item",
  "stock_movement",
  "order_payment",
  "audit",
] as const;
export type SyncEntity = (typeof SYNC_ENTITIES)[number];

/** VAT rate in basis points (750 = 7.5%). Per-product, defaulting to this. */
export const DEFAULT_VAT_BPS = 750;

/** Background sync cadence and batching. Short for near-real-time LAN sync;
 *  a local write also triggers an immediate cycle (see requestSync). */
export const SYNC_INTERVAL_MS = 5_000;
export const SYNC_PUSH_BATCH_SIZE = 200;
export const SYNC_MAX_ATTEMPTS = 10;
