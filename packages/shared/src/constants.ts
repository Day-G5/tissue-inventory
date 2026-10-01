/** Fixed location id for v1 (single shop). Schema is multi-location-ready. */
export const DEFAULT_LOCATION_ID = "loc_default";

export const ROLES = ["admin", "salesperson"] as const;
export type Role = (typeof ROLES)[number];

export const MOVEMENT_TYPES = ["in", "out", "sale"] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export const PAYMENT_METHODS = ["cash", "transfer"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Entities carried in the sync outbox / push payload. */
export const SYNC_ENTITIES = ["sale", "sale_item", "stock_movement", "audit"] as const;
export type SyncEntity = (typeof SYNC_ENTITIES)[number];

/** Background sync cadence and batching. */
export const SYNC_INTERVAL_MS = 45_000;
export const SYNC_PUSH_BATCH_SIZE = 200;
export const SYNC_MAX_ATTEMPTS = 10;
