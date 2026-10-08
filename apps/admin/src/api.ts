import type { LoginResponse, ReportId, ReportTable, SalesOrder, ProductSalesRow } from "@tissue/shared";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8787";

export async function login(username: string, password: string): Promise<LoginResponse> {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) throw new Error("Invalid username or password");
  return (await res.json()) as LoginResponse;
}

async function getJson<T>(url: string, token: string): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) throw new Error("Session expired — please sign in again.");
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return (await res.json()) as T;
}

/** Fetch a finished report table (built on the Worker against D1). */
export function fetchReportTable(token: string, id: ReportId, from: string, to: string): Promise<ReportTable> {
  const qs = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  return getJson<ReportTable>(`${API_URL}/reports/table/${id}?${qs}`, token);
}

/** Fetch order-grouped sales detail (real checkouts with line items). */
export async function fetchSalesOrders(token: string, from: string, to: string): Promise<SalesOrder[]> {
  const qs = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  const r = await getJson<{ orders: SalesOrder[] }>(`${API_URL}/reports/sales-orders?${qs}`, token);
  return r.orders ?? [];
}

/** Fetch top-selling products (structured) for cards / compare / mix chart. */
export async function fetchTopSellers(token: string, from: string, to: string): Promise<ProductSalesRow[]> {
  const qs = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  const r = await getJson<{ products: ProductSalesRow[] }>(`${API_URL}/reports/top-sellers?${qs}`, token);
  return r.products ?? [];
}
