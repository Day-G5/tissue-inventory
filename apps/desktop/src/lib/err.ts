/** Extract a human-readable message from anything thrown.
 *  tauri-plugin-sql rejects with a plain string (not an Error), so a naive
 *  `(err as Error).message` comes back undefined — this handles every shape. */
export function errorText(err: unknown): string {
  if (err == null) return "Unknown error";
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message || err.name || "Error";
  if (typeof err === "object") {
    const m = (err as Record<string, unknown>).message;
    if (typeof m === "string" && m) return m;
    try { return JSON.stringify(err); } catch { /* fall through */ }
  }
  return String(err);
}
