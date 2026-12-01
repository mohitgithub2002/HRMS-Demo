import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DecryptError, decryptWith, encryptWith } from "@/core/crypto";

describe("field encryption", () => {
  it("reads back what it wrote with the same key", () => {
    const key = randomBytes(32);
    expect(decryptWith(key, encryptWith(key, "123456789012"))).toBe("123456789012");
  });

  it("says plainly when a value was saved with another key (DATA_ENCRYPTION_KEY changed), or is damaged", () => {
    const saved = encryptWith(randomBytes(32), "123456789012");
    expect(() => decryptWith(randomBytes(32), saved)).toThrow(DecryptError);
    expect(() => decryptWith(randomBytes(32), "not-a-token")).toThrow(DecryptError);
  });
});
