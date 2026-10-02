import type { LoginResponse, ReportId, ReportTable } from "@tissue/shared";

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
