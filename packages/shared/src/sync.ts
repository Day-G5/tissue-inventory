import { z } from "zod";
import {
  SaleSchema,
  SaleItemSchema,
  StockMovementSchema,
  AuditEntrySchema,
  ProductSchema,
  UserSchema,
} from "./schemas.js";

// ---- Push (shop -> cloud): append-only events, idempotent by row id ----

export const SyncEventSchema = z.discriminatedUnion("entity", [
  z.object({ entity: z.literal("sale"), data: SaleSchema }),
  z.object({ entity: z.literal("sale_item"), data: SaleItemSchema }),
  z.object({ entity: z.literal("stock_movement"), data: StockMovementSchema }),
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
  rejected: z
    .array(z.object({ id: z.string(), reason: z.string() }))
    .optional(),
});
export type PushResponse = z.infer<typeof PushResponseSchema>;

// ---- Pull (cloud -> shop): admin-owned catalogue & staff since watermark ----

export const PullResponseSchema = z.object({
  products: z.array(ProductSchema),
  users: z.array(UserSchema),
  server_time: z.string(), // new watermark
});
export type PullResponse = z.infer<typeof PullResponseSchema>;
