import { describe, it, expect } from "vitest";
import { hashPassword, verifyPassword } from "../src/index.js";

describe("password hashing", () => {
  it("verifies a correct PIN", async () => {
    const hash = await hashPassword("1750");
    expect(await verifyPassword("1750", hash)).toBe(true);
  });

  it("rejects a wrong PIN", async () => {
    const hash = await hashPassword("1750");
    expect(await verifyPassword("0000", hash)).toBe(false);
  });

  it("uses a random salt (same PIN hashes differently each time)", async () => {
    const a = await hashPassword("admin123");
    const b = await hashPassword("admin123");
    expect(a).not.toBe(b);
    expect(await verifyPassword("admin123", a)).toBe(true);
    expect(await verifyPassword("admin123", b)).toBe(true);
  });

  it("rejects a malformed hash", async () => {
    expect(await verifyPassword("x", "not-a-valid-hash")).toBe(false);
  });
});
