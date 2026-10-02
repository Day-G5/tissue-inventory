import { useCallback, useRef, useState } from "react";

export type ToastKind = "success" | "error";
export interface ToastItem { id: number; kind: ToastKind; message: string; }

/** Tiny toast queue. Toasts auto-dismiss; click to dismiss early. */
export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  const push = useCallback((kind: ToastKind, message: string) => {
    const id = ++seq.current;
    setToasts((t) => [...t, { id, kind, message }]);
    // Success auto-dismisses; errors stay until clicked so they can be read.
    if (kind === "success") {
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
    }
  }, []);

  return { toasts, push, dismiss };
}

export function ToastHost({ toasts, dismiss }: { toasts: ToastItem[]; dismiss: (id: number) => void }) {
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex flex-col gap-2">
      {toasts.map((t) => (
        <button
          key={t.id}
          onClick={() => dismiss(t.id)}
          className={
            "pointer-events-auto flex items-start gap-2 rounded-lg px-4 py-3 text-left text-sm text-white shadow-lg " +
            (t.kind === "success" ? "max-w-xs bg-green-600" : "max-w-md bg-red-600")
          }
        >
          <span className="font-bold leading-5">{t.kind === "success" ? "✓" : "!"}</span>
          <span>
            {t.message}
            {t.kind === "error" && <span className="mt-1 block text-xs text-white/70">tap to dismiss</span>}
          </span>
        </button>
      ))}
    </div>
  );
}
