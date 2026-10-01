import { describe, it, expect } from "vitest";
import { uuidv7 } from "../src/index.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("uuidv7", () => {
  it("has the right shape, version and variant", () => {
    const id = uuidv7();
    expect(id).toMatch(UUID_RE);
  });

  it("is unique across many generations", () => {
    const set = new Set<string>();
    for (let i = 0; i < 5000; i++) set.add(uuidv7());
    expect(set.size).toBe(5000);
  });

  it("is time-ordered (ids from a later ms sort after earlier ones)", async () => {
    const a = uuidv7();
    await new Promise((r) => setTimeout(r, 3));
    const b = uuidv7();
    expect(b > a).toBe(true);
  });
});
