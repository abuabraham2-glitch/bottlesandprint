import { describe, expect, it } from "vitest";
import { BUCKETS, countNewByBucket, normalizeBucket } from "@/lib/buckets";

describe("bucket normalization", () => {
  it("preserves every supported bucket", () => {
    for (const { key } of BUCKETS) expect(normalizeBucket(key)).toBe(key);
  });

  it("groups missing and unknown buckets under GENERAL", () => {
    for (const value of [null, undefined, "", "UNKNOWN", "artwork"])
      expect(normalizeBucket(value)).toBe("GENERAL");
  });
});
describe("countNewByBucket", () => {
  const inbound = (read: boolean) => ({ is_read: read, direction: "inbound", from_email: "c@x.com" });
  it("counts a thread with one unread inbound row", () => {
    const t = { bucket: "ARTWORK" };
    expect(countNewByBucket([t], () => [inbound(false), inbound(true)]).ARTWORK).toBe(1);
  });
  it("ignores unread outbound rows", () => {
    const t = { bucket: "ORDER" };
    expect(countNewByBucket([t], () => [{ is_read: false, direction: "outbound", from_email: "abu@bottlesandprint.com" }]).ORDER).toBe(0);
  });
  it("counts two unread rows in one thread once", () => {
    const t = { bucket: null };
    expect(countNewByBucket([t], () => [inbound(false), inbound(false)]).GENERAL).toBe(1);
  });
});
