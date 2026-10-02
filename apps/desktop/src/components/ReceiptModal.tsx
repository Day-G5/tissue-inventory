import { useRef } from "react";

export function ReceiptModal({ html, onClose, title = "Receipt" }: { html: string; onClose: () => void; title?: string }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);

  function print() {
    const win = iframeRef.current?.contentWindow;
    if (win) {
      win.focus();
      win.print();
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="font-semibold text-brand">{title}</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800">✕</button>
        </div>
        <iframe
          ref={iframeRef}
          title="receipt"
          srcDoc={html}
          className="h-[60vh] w-full border-0"
        />
        <div className="flex justify-end gap-2 border-t px-4 py-3">
          <button onClick={onClose} className="rounded border px-4 py-2 text-sm">Close</button>
          <button onClick={print} className="rounded bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-light">
            Print
          </button>
        </div>
      </div>
    </div>
  );
}
