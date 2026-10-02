import type { OrderStatus } from "@tissue/shared";

const STYLES: Record<OrderStatus, { label: string; cls: string }> = {
  pending: { label: "Pending", cls: "bg-amber-100 text-amber-800" },
  released: { label: "Approved", cls: "bg-green-100 text-green-700" },
  cancelled: { label: "Cancelled", cls: "bg-gray-100 text-gray-500" },
};

/** Small coloured badge for an order's status. "released" reads as "Approved"
 *  since that's the word staff use once an order has been approved & sold. */
export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const s = STYLES[status] ?? STYLES.pending;
  return (
    <span className={"inline-block rounded px-1.5 py-0.5 text-xs font-medium " + s.cls}>
      {s.label}
    </span>
  );
}
