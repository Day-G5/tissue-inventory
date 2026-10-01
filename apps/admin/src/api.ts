import type { LoginResponse } from "@tissue/shared";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8787";

export interface Summary {
  from: string;
  to: string;
  sales_count: number;
  revenue_kobo: number;
  low_stock_count: number;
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

export async function fetchSummary(token: string): Promise<Summary> {
  const res = await fetch(`${API_URL}/reports/summary`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error("Failed to load summary");
  return (await res.json()) as Summary;
}
