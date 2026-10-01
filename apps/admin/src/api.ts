import type { LoginResponse } from "@tissue/shared";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8787";

export interface Summary {
  from: string;
  to: string;
  sales_count: number;
  revenue_kobo: number;
  vat_kobo: number;
  low_stock_count: number;
}

export interface TopProduct {
  id: string;
  name: string;
  qty_sold: number;
  revenue_kobo: number;
}

export interface StockRow {
  id: string;
  name: string;
  category: string | null;
  qty_on_hand: number;
  low_stock_level: number;
  sell_price_kobo: number;
}

export async function login(username: string, password: string): Promise<LoginResponse> {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) throw new Error("Invalid username or password");
  return (await res.json()) as LoginResponse;
}

function authed(token: string): RequestInit {
  return { headers: { Authorization: `Bearer ${token}` } };
}

async function getJson<T>(url: string, token: string): Promise<T> {
  const res = await fetch(url, authed(token));
  if (res.status === 401) throw new Error("Session expired — please sign in again.");
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return (await res.json()) as T;
}

export function dayRange(dateInput: string): { from: string; to: string } {
  const [y, m, d] = dateInput.split("-").map(Number);
  const from = new Date(y, m - 1, d, 0, 0, 0, 0).toISOString();
  const to = new Date(y, m - 1, d, 23, 59, 59, 999).toISOString();
  return { from, to };
}

export function fetchSummary(token: string, from: string, to: string): Promise<Summary> {
  return getJson<Summary>(`${API_URL}/reports/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, token);
}

export function fetchTopProducts(token: string, from: string, to: string, limit = 5): Promise<{ products: TopProduct[] }> {
  return getJson(`${API_URL}/reports/top-products?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&limit=${limit}`, token);
}

export function fetchStockBalance(token: string): Promise<{ as_of: string; products: StockRow[] }> {
  return getJson(`${API_URL}/reports/stock-balance`, token);
}
