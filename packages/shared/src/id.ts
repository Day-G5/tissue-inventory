// UUIDv7 — time-ordered, generated offline (no central counter needed).
// Works in the Tauri webview, browsers, and the Workers runtime.

const cryptoRef = globalThis as unknown as {
  crypto: { getRandomValues<T extends ArrayBufferView>(array: T): T };
};

/** Generate a UUIDv7 string (lowercase, dashed). */
export function uuidv7(): string {
  const ts = Date.now();
  const bytes = new Uint8Array(16);

  // 48-bit big-endian millisecond timestamp.
  bytes[0] = Math.floor(ts / 2 ** 40) & 0xff;
  bytes[1] = Math.floor(ts / 2 ** 32) & 0xff;
  bytes[2] = Math.floor(ts / 2 ** 24) & 0xff;
  bytes[3] = Math.floor(ts / 2 ** 16) & 0xff;
  bytes[4] = Math.floor(ts / 2 ** 8) & 0xff;
  bytes[5] = ts & 0xff;

  // Remaining 10 bytes random.
  const rnd = new Uint8Array(10);
  cryptoRef.crypto.getRandomValues(rnd);
  bytes.set(rnd, 6);

  // Version 7 and RFC 4122 variant.
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
