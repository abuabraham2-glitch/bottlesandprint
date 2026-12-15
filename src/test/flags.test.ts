import { describe, expect, it } from "vitest";
import { autoFlag, formatWait, threadClockStart, weekdayHoursBetween } from "@/lib/flags";

describe("weekday hours", () => {
  it("counts six hours on Monday", () => {
    expect(weekdayHoursBetween(new Date(2026, 11, 7, 9, 0).getTime(), new Date(2026, 11, 7, 15, 0).getTime())).toBe(6);
  });
  it("counts Friday evening and Monday morning but not the weekend", () => {
    expect(weekdayHoursBetween(new Date(2026, 11, 4, 17, 0).getTime(), new Date(2026, 11, 7, 1, 0).getTime())).toBe(8);
  });
  it("counts no hours during the weekend", () => {
    expect(weekdayHoursBetween(new Date(2026, 11, 5, 10, 0).getTime(), new Date(2026, 11, 6, 10, 0).getTime())).toBe(0);
  });
  it("counts 24 weekday hours from Friday noon to Monday noon", () => {
    expect(weekdayHoursBetween(new Date(2026, 11, 4, 12, 0).getTime(), new Date(2026, 11, 7, 12, 0).getTime())).toBe(24);
  });
  it("returns zero when end precedes start", () => {
    expect(weekdayHoursBetween(new Date(2026, 11, 7, 15, 0).getTime(), new Date(2026, 11, 7, 9, 0).getTime())).toBe(0);
  });
});

describe("wait formatting", () => {
  it.each([[0.5, "<1h"], [5.9, "5h"], [27, "1d 3h"], [48, "2d"]] as const)("formats %s hours as %s", (hours, expected) => {
    expect(formatWait(hours)).toBe(expected);
  });
});

describe("automatic flags", () => {
  it("always flags quotes", () => expect(autoFlag("QUOTE_NEEDED", 0)).toBe("solid"));
  it("quotes stay flagged regardless of wait time", () => expect(autoFlag("QUOTE_NEEDED", 500)).toBe("solid"));
  it("never auto-flags general inquiries, no matter how long they wait", () => {
    expect(autoFlag("GENERAL", 0)).toBe("none");
    expect(autoFlag("GENERAL", 23.9)).toBe("none");
    expect(autoFlag("GENERAL", 24)).toBe("none");
    expect(autoFlag("GENERAL", 1000)).toBe("none");
  });
  it.each(["ARTWORK", "ORDER", "BILLS", "FYI"] as const)("does not automatically flag %s", (bucket) => {
    expect(autoFlag(bucket, 100)).toBe("none");
  });
});

describe("thread clock", () => {
  const timestamp = (hour: number) => new Date(2026, 11, 7, hour, 0).toISOString();
  it("uses the earliest pending inbound after the latest outbound reply", () => {
    expect(threadClockStart([
      { direction: "inbound", status: "pending", original_sent_at: timestamp(8), created_at: timestamp(8) },
      { direction: "outbound", status: "approved_sent", approved_sent_at: timestamp(10), created_at: timestamp(9) },
      { direction: "inbound", status: "resolved", created_at: timestamp(11) },
      { direction: "inbound", status: "needs_response", original_sent_at: timestamp(12), created_at: timestamp(14) },
      { direction: "inbound", status: "pending", created_at: timestamp(13) },
    ], 0)).toBe(new Date(2026, 11, 7, 12, 0).getTime());
  });
  it("uses the earliest pending inbound when there is no outbound", () => {
    expect(threadClockStart([
      { from_email: "customer@example.com", status: "pending", created_at: timestamp(9) },
      { direction: "inbound", status: "needs_response", created_at: timestamp(8) },
    ], 0)).toBe(new Date(2026, 11, 7, 8, 0).getTime());
  });
  it("falls back when no inbound qualifies", () => {
    expect(threadClockStart([
      { direction: "outbound", status: "archived", original_sent_at: timestamp(10), created_at: timestamp(9) },
      { direction: "inbound", status: "pending", created_at: timestamp(10) },
    ], 123)).toBe(123);
  });
});