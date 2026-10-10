import { z } from "zod";
import { ROLES, MOVEMENT_TYPES, PAYMENT_METHODS, ORDER_STATUSES } from "./constants.js";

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
  // Salesperson may approve/release their own orders (admin-granted). Default 0
  // tolerates rows/payloads from before this field existed.
  can_approve: boolInt.default(0),
  // Salesperson may receive/remove stock (admin-granted). Default 0.
  can_stock: boolInt.default(0),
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
  // Hygiene-distributor fields (sell by bundle, VAT-tracked):
  brand: z.string().nullable().optional(),
  item_code: z.string().nullable().optional(),
  barcode: z.string().nullable().optional(),
  unit_in_bundle: qty.nullable().optional(),
  vat_rate_bps: z.number().int(), // 750 = 7.5%
  cost_price_kobo: kobo, // Timsur's purchase cost (may be 0 until known)
  sell_price_kobo: kobo, // flat BUNDLE selling price
  low_stock_level: qty,
  qty_on_hand: qty,
  active: boolInt,
  created_at: ts,
  updated_at: ts,
});
export type Product = z.infer<typeof ProductSchema>;

export const OrderSchema = z.object({
  id,
  location_id: id,
  order_no: z.string().min(1),
  customer_name: z.string().nullable().optional(),
  customer_phone: z.string().nullable().optional(),
  // Sold on credit (accounts receivable): paid down via order_payments.
  is_credit: boolInt.default(0),
  user_id: id,
  status: z.enum(ORDER_STATUSES),
  subtotal_ex_vat_kobo: kobo,
  vat_kobo: kobo,
  total_kobo: kobo, // VAT-inclusive total
  payment_method: z.enum(PAYMENT_METHODS).nullable().optional(),
  note: z.string().nullable().optional(),
  created_at: ts,
  released_at: ts.nullable().optional(),
  released_by: id.nullable().optional(),
  // Bumped on raise/release/cancel; drives last-write-wins across devices.
  // Empty string tolerated for rows created before this column existed.
  updated_at: z.string().default(""),
});
export type Order = z.infer<typeof OrderSchema>;

export const OrderItemSchema = z.object({
  id,
  order_id: id,
  product_id: id,
  qty,
  unit_price_kobo: kobo,
  line_total_kobo: kobo,
});
export type OrderItem = z.infer<typeof OrderItemSchema>;

// A payment against a credit order (append-only; a sale can have several).
export const OrderPaymentSchema = z.object({
  id,
  location_id: id,
  order_id: id,
  amount_kobo: kobo,
  method: z.enum(PAYMENT_METHODS),
  user_id: id,
  note: z.string().nullable().optional(),
  created_at: ts,
});
export type OrderPayment = z.infer<typeof OrderPaymentSchema>;

export const StockMovementSchema = z.object({
  id,
  location_id: id,
  product_id: id,
  type: z.enum(MOVEMENT_TYPES),
  qty_delta: qty,
  unit_cost_kobo: kobo.nullable().optional(),
  reason: z.string().nullable().optional(),
  order_id: id.nullable().optional(),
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
