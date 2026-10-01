import { z } from "zod";
import { ROLES, MOVEMENT_TYPES, PAYMENT_METHODS } from "./constants.js";

// Entity schemas mirror packages/db/migrations/0001_init.sql.
// They are the single source of truth for row shapes across desktop/worker/admin.

const id = z.string().min(1);
const ts = z.string().min(1); // UTC ISO-8601
const kobo = z.number().int();
const qty = z.number().int();
const boolInt = z.union([z.literal(0), z.literal(1)]);

export const UserSchema = z.object({
  id,
  location_id: id,
  full_name: z.string().min(1),
  username: z.string().min(1),
  role: z.enum(ROLES),
  pin_hash: z.string().min(1),
  active: boolInt,
  created_at: ts,
  updated_at: ts,
});
export type User = z.infer<typeof UserSchema>;

export const ProductSchema = z.object({
  id,
  location_id: id,
  name: z.string().min(1),
  category: z.string().nullable().optional(),
  sku: z.string().nullable().optional(),
  cost_price_kobo: kobo,
  sell_price_kobo: kobo,
  low_stock_level: qty,
  qty_on_hand: qty,
  active: boolInt,
  created_at: ts,
  updated_at: ts,
});
export type Product = z.infer<typeof ProductSchema>;

export const SaleSchema = z.object({
  id,
  location_id: id,
  user_id: id,
  total_kobo: kobo,
  payment_method: z.enum(PAYMENT_METHODS).nullable().optional(),
  note: z.string().nullable().optional(),
  receipt_no: z.string().min(1),
  created_at: ts,
});
export type Sale = z.infer<typeof SaleSchema>;

export const SaleItemSchema = z.object({
  id,
  sale_id: id,
  product_id: id,
  qty,
  unit_price_kobo: kobo,
  line_total_kobo: kobo,
});
export type SaleItem = z.infer<typeof SaleItemSchema>;

export const StockMovementSchema = z.object({
  id,
  location_id: id,
  product_id: id,
  type: z.enum(MOVEMENT_TYPES),
  qty_delta: qty,
  unit_cost_kobo: kobo.nullable().optional(),
  reason: z.string().nullable().optional(),
  sale_id: id.nullable().optional(),
  user_id: id,
  created_at: ts,
});
export type StockMovement = z.infer<typeof StockMovementSchema>;

export const AuditEntrySchema = z.object({
  id,
  location_id: id,
  user_id: id.nullable().optional(),
  action: z.string().min(1),
  entity: z.string().nullable().optional(),
  detail: z.string().nullable().optional(),
  created_at: ts,
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;
