// A tiny in-app event bus so screens can refresh themselves when sync pulls new
// data from another device, without the user having to switch tabs and back.

type Listener = () => void;
const listeners = new Set<Listener>();

/** Subscribe to "data changed" (e.g. a sync pulled new orders/stock). Returns an
 *  unsubscribe function — call it on unmount. */
export function onDataChanged(cb: Listener): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/** Notify all subscribers that local data changed and screens should reload. */
export function emitDataChanged(): void {
  for (const cb of [...listeners]) {
    try { cb(); } catch { /* a bad listener must not break the others */ }
  }
}
