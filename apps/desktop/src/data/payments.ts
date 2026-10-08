import type { Database } from "./db.js";
import type { SessionUser } from "./auth.js";
import { enqueue } from "./outbox.js";
import { writeAudit } from "./audit.js";
import { uuidv7, DEFAULT_LOCATION_ID, formatNaira, type OrderPayment, type PaymentMethod } from "@tissue/shared";

export interface RecordPaymentInput {
  order_id: string;
  amount_kobo: number;
  method: PaymentMethod;
  note?: string | null;
}

/** Record a payment against a credit order (full or partial). Append-only and
 *  synced like a movement; audited. Admin + salespeople may record payments. */
export async function recordPayment(db: Database, user: SessionUser, input: RecordPaymentInput): Promise<void> {
  if (!Number.isFinite(input.amount_kobo) || input.amount_kobo <= 0) {
    throw new Error("Amount must be greater than zero.");
  }
  const payment: OrderPayment = {
    id: uuidv7(),
    location_id: DEFAULT_LOCATION_ID,
    order_id: input.order_id,
    amount_kobo: Math.round(input.amount_kobo),
    method: input.method,
    user_id: user.id,
    note: input.note?.trim() || null,
    created_at: new Date().toISOString(),
  };
  await db.execute(
    "INSERT INTO order_payments (id, location_id, order_id, amount_kobo, method, user_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [payment.id, payment.location_id, payment.order_id, payment.amount_kobo, payment.method, payment.user_id, payment.note, payment.created_at],
  );
  await enqueue(db, "order_payment", payment);

  const ord = await db.select<{ order_no: string }[]>("SELECT order_no FROM orders WHERE id = ?", [input.order_id]);
  await writeAudit(db, user.id, "payment.record", "orders",
    `${ord[0]?.order_no ?? input.order_id} ${formatNaira(payment.amount_kobo)} (${payment.method})`);
}

export async function orderPaidKobo(db: Database, orderId: string): Promise<number> {
  const r = await db.select<{ paid: number }[]>(
    "SELECT COALESCE(SUM(amount_kobo),0) AS paid FROM order_payments WHERE order_id = ?",
    [orderId],
  );
  return r[0]?.paid ?? 0;
}

export interface PaymentRow extends OrderPayment {
  user_name: string | null;
}
export async function listOrderPayments(db: Database, orderId: string): Promise<PaymentRow[]> {
  return db.select<PaymentRow[]>(
    "SELECT p.*, u.full_name AS user_name FROM order_payments p LEFT JOIN users u ON u.id = p.user_id WHERE p.order_id = ? ORDER BY p.created_at",
    [orderId],
  );
}

export interface DebtorRow {
  order_id: string;
  order_no: string;
  customer_name: string | null;
  customer_phone: string | null;
  total_kobo: number;
  paid_kobo: number;
  outstanding_kobo: number;
  created_at: string;
  raised_by_name: string | null;
}

export interface DebtorQuery {
  userId?: string;
  from?: string;
  to?: string;
  onlyOutstanding?: boolean;
  limit?: number;
  offset?: number;
}

/** Credit sales (released) with amount paid and outstanding, newest first. */
export async function listDebtors(db: Database, opts: DebtorQuery = {}): Promise<DebtorRow[]> {
  const limit = opts.limit ?? 100;
  const offset = opts.offset ?? 0;
  const paidExpr = "COALESCE((SELECT SUM(amount_kobo) FROM order_payments p WHERE p.order_id = o.id),0)";
  const clauses = ["o.is_credit = 1", "o.status = 'released'"];
  const params: unknown[] = [];
  if (opts.userId) { clauses.push("o.user_id = ?"); params.push(opts.userId); }
  if (opts.from) { clauses.push("o.created_at >= ?"); params.push(opts.from); }
  if (opts.to) { clauses.push("o.created_at <= ?"); params.push(opts.to); }
  if (opts.onlyOutstanding) clauses.push(`(o.total_kobo - ${paidExpr}) > 0`);
  params.push(limit, offset);
  return db.select<DebtorRow[]>(
    `SELECT o.id AS order_id, o.order_no, o.customer_name, o.customer_phone, o.total_kobo, o.created_at,
            u.full_name AS raised_by_name,
            ${paidExpr} AS paid_kobo,
            (o.total_kobo - ${paidExpr}) AS outstanding_kobo
     FROM orders o LEFT JOIN users u ON u.id = o.user_id
     WHERE ${clauses.join(" AND ")}
     ORDER BY o.created_at DESC
     LIMIT ? OFFSET ?`,
    params,
  );
}
