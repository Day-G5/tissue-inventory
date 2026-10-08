import { z } from "zod";
import {
  OrderSchema,
  OrderItemSchema,
  StockMovementSchema,
  OrderPaymentSchema,
  AuditEntrySchema,
  ProductSchema,
  UserSchema,
} from "./schemas.js";

// ---- Push (shop -> cloud) ----
// Orders / items / movements / audit are append-only (idempotent by id).
// Products / users are admin-owned catalogue rows (last-write-wins on updated_at).
export const SyncEventSchema = z.discriminatedUnion("entity", [
  z.object({ entity: z.literal("user"), data: UserSchema }),
  z.object({ entity: z.literal("product"), data: ProductSchema }),
  z.object({ entity: z.literal("order"), data: OrderSchema }),
  z.object({ entity: z.literal("order_item"), data: OrderItemSchema }),
  z.object({ entity: z.literal("stock_movement"), data: StockMovementSchema }),
  z.object({ entity: z.literal("order_payment"), data: OrderPaymentSchema }),
  z.object({ entity: z.literal("audit"), data: AuditEntrySchema }),
]);
export type SyncEvent = z.infer<typeof SyncEventSchema>;

export const PushRequestSchema = z.object({
  device_token: z.string().min(1),
  events: z.array(SyncEventSchema).max(500),
});
export type PushRequest = z.infer<typeof PushRequestSchema>;

export const PushResponseSchema = z.object({
  accepted: z.array(z.string()),
  rejected: z.array(z.object({ id: z.string(), reason: z.string() })).optional(),
});
export type PushResponse = z.infer<typeof PushResponseSchema>;

// ---- Pull (cloud -> shop): admin-owned catalogue & staff since watermark ----
export const PullResponseSchema = z.object({
  products: z.array(ProductSchema),
  users: z.array(UserSchema),
  // Full-mirror: transactions replicate down too, so every device converges.
  orders: z.array(OrderSchema).default([]),
  order_items: z.array(OrderItemSchema).default([]),
  stock_movements: z.array(StockMovementSchema).default([]),
  order_payments: z.array(OrderPaymentSchema).default([]),
  server_time: z.string(),
});
export type PullResponse = z.infer<typeof PullResponseSchema>;
