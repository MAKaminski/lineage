import { describe, expect, it } from "vitest";
import { blobStore, bundleKey, defaultStore, memoryStore, offStore } from "./store";
import { RawBundle } from "./schema";
import partial from "../../fixtures/min/_partial.json";

describe("BE.bundle.store", () => {
  it("key is versioned and keeps old-style ids as paths", () => {
    expect(bundleKey("2609.00006")).toBe("bundles/v1/2609.00006.json");
    expect(bundleKey("hep-th/9901001")).toBe("bundles/v1/hep-th/9901001.json");
  });

  it("Blob is on only when a store is connected (token or OIDC store id)", () => {
    expect(defaultStore({})).toBe(offStore);
    expect(defaultStore({ BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_x" })).toBe(blobStore);
    expect(defaultStore({ BLOB_STORE_ID: "store_x" })).toBe(blobStore);
  });

  it("memory store round-trips a bundle", async () => {
    const s = memoryStore();
    const raw = RawBundle.parse(partial);
    expect(await s.get("2601.00001")).toBeNull();
    await s.put("2601.00001", raw);
    expect(await s.get("2601.00001")).toMatchObject(raw); // + fetchedAt stamped on put (ADR 0015)
    expect((await s.get("2601.00001"))?.fetchedAt).toBeTruthy();
  });
});
