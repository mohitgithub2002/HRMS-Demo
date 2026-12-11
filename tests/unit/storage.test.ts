import { describe, expect, it } from "vitest";
import { storageDriver } from "@/core/storage";

describe("where files are kept", () => {
  it("is always the database on Vercel, even when STORAGE_DRIVER says disk (its disk is read-only)", () => {
    expect(storageDriver({ VERCEL: "1", STORAGE_DRIVER: "disk" })).toBe("database");
    expect(storageDriver({ VERCEL: "1" })).toBe("database");
  });

  it("follows STORAGE_DRIVER elsewhere, disk by default", () => {
    expect(storageDriver({})).toBe("disk");
    expect(storageDriver({ STORAGE_DRIVER: "database" })).toBe("database");
  });
});
