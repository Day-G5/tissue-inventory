// Monotonic timestamp for last-write-wins fields. The shop's laptop clocks
// differ, so a write made on a slower clock could get an `updated_at` that is
// EARLIER than the value it is replacing — and last-write-wins would then drop
// it (e.g. an approval losing to the raise it supersedes). Stamping each update
// as max(wall clock, previous + 1ms) keeps `updated_at` strictly increasing per
// row across devices, as long as the writer has already synced the prior value
// (which it has — it just read the row to change it).
export function nextUpdatedAt(prev?: string | null): string {
  const now = Date.now();
  const prevMs = prev ? Date.parse(prev) : NaN;
  const base = Number.isNaN(prevMs) ? now : Math.max(now, prevMs + 1);
  return new Date(base).toISOString();
}
