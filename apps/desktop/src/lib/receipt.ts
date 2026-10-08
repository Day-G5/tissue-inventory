import { formatNaira, type Order, type OrderItem } from "@tissue/shared";
import { BUSINESS_NAME } from "../config.js";

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;",
  );
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });
}

/** Build a standalone HTML document for an order's receipt (preview + print).
 *  `servedBy` is the salesperson who raised it; `approvedBy` is the admin who
 *  released it (shown filled-in on a released receipt). */
export function buildReceiptHtml(
  order: Order,
  items: (OrderItem & { name: string })[],
  servedBy: string,
  approvedBy?: string | null,
): string {
  const released = order.status === "released";
  const title = released ? "SALES RECEIPT" : "ORDER — FOR APPROVAL";
  const payLabel = order.is_credit ? "CREDIT" : (order.payment_method ? order.payment_method.toUpperCase() : "");
  const statusBanner = released
    ? `<div class="banner ok">RELEASED${payLabel ? " · " + esc(payLabel) : ""}</div>`
    : `<div class="banner warn">PENDING APPROVAL — STOCK NOT YET RELEASED</div>`;

  const rows = items
    .map(
      (it) => `<tr>
        <td>${esc(it.name)}</td>
        <td class="num">${it.qty}</td>
        <td class="num">${formatNaira(it.unit_price_kobo)}</td>
        <td class="num">${formatNaira(it.line_total_kobo)}</td>
      </tr>`,
    )
    .join("");

  const signatures = released
    ? `<div class="approved">Approved by: <strong>${esc(approvedBy ?? "—")}</strong></div>
       <div class="sign">
         <div><span></span>Released by (sign)</div>
       </div>`
    : `<div class="sign">
         <div><span></span>Approved by</div>
         <div><span></span>Released by</div>
       </div>`;

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(order.order_no)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", system-ui, sans-serif; color: #111; margin: 0; padding: 16px; }
  .wrap { max-width: 420px; margin: 0 auto; }
  h1 { font-size: 20px; margin: 0; text-align: center; }
  .sub { text-align: center; color: #555; font-size: 12px; margin-bottom: 8px; }
  .title { text-align: center; font-weight: bold; letter-spacing: 1px; margin: 6px 0; }
  .banner { text-align: center; font-weight: bold; padding: 4px; border-radius: 4px; margin: 6px 0; font-size: 12px; }
  .banner.warn { background: #fff3cd; color: #7a5b00; border: 1px solid #ffe08a; }
  .banner.ok { background: #e5f5ea; color: #136b35; border: 1px solid #aee0bf; }
  .meta { font-size: 12px; margin: 8px 0; }
  .meta div { display: flex; justify-content: space-between; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 6px; }
  th, td { padding: 4px 2px; border-bottom: 1px solid #ddd; text-align: left; }
  th.num, td.num { text-align: right; }
  .totals { margin-top: 8px; font-size: 12px; }
  .totals > div { display: flex; justify-content: space-between; padding: 1px 0; }
  .totals .grand { font-weight: bold; font-size: 15px; border-top: 1px solid #333; margin-top: 3px; padding-top: 4px; }
  .approved { margin-top: 20px; font-size: 12px; }
  .sign { display: flex; gap: 16px; margin-top: 28px; font-size: 11px; }
  .sign div { flex: 1; }
  .sign span { display: block; border-top: 1px solid #333; margin-bottom: 2px; height: 1px; }
  .foot { text-align: center; color: #888; font-size: 10px; margin-top: 14px; }
  @media print { body { padding: 0; } .wrap { max-width: none; } }
</style></head>
<body><div class="wrap">
  <h1>${esc(BUSINESS_NAME)}</h1>
  <div class="sub">Sales &amp; Inventory</div>
  <div class="title">${title}</div>
  ${statusBanner}
  <div class="meta">
    <div><span>Order No.</span><span>${esc(order.order_no)}</span></div>
    <div><span>Date</span><span>${fmtDate(order.released_at ?? order.created_at)}</span></div>
    <div><span>Customer</span><span>${esc(order.customer_name ?? "—")}</span></div>
    ${order.customer_phone ? `<div><span>Phone</span><span>${esc(order.customer_phone)}</span></div>` : ""}
    ${order.is_credit ? `<div><span>Payment</span><span>Credit — on account</span></div>` : ""}
    <div><span>Served by</span><span>${esc(servedBy)}</span></div>
  </div>
  <table>
    <thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Price ex-VAT</th><th class="num">Total</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="totals">
    <div><span>Subtotal (ex-VAT)</span><span>${formatNaira(order.subtotal_ex_vat_kobo)}</span></div>
    <div><span>VAT (7.5%)</span><span>${formatNaira(order.vat_kobo)}</span></div>
    <div class="grand"><span>TOTAL</span><span>${formatNaira(order.total_kobo)}</span></div>
  </div>
  ${order.note ? `<div class="meta" style="margin-top:8px"><em>${esc(order.note)}</em></div>` : ""}
  ${signatures}
  <div class="foot">Powered by Timsur Farms Inventory</div>
</div></body></html>`;
}
