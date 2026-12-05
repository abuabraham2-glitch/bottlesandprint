import { describe, expect, it } from "vitest";
import { BUCKETS, normalizeBucket } from "@/lib/buckets";

describe("bucket normalization", () => {
  it("preserves every supported bucket", () => {
    for (const { key } of BUCKETS) expect(normalizeBucket(key)).toBe(key);
  });

  it("groups missing and unknown buckets under GENERAL", () => {
    for (const value of [null, undefined, "", "UNKNOWN", "artwork"])
      expect(normalizeBucket(value)).toBe("GENERAL");
  });
});