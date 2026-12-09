import { describe, expect, it } from "vitest";
import { askCutoff, canWait, leftToday, newSinceMorning, startWith, waitUntilLabel, type AskThread } from "@/lib/askBox";

const t = (o: Partial<AskThread> & { id: string }): AskThread => ({
  bucket: "GENERAL", name: "Name", subject: "Subject", waitHours: 1, red: false, followUp: false, lastInboundMs: null, ...o,
});
const at = (h: number, m = 0) => new Date(2026, 11, 8, h, m).getTime(); /* Tue Dec 8, local time */
const NOW = new Date(2026, 11, 8, 15, 0);

describe("ask box: cutoff and label", () => {
  it("cutoff is 8:00 AM today, or midnight before 8:00", () => {
    expect(askCutoff(new Date(2026, 11, 8, 15, 0)).getTime()).toBe(at(8));
    expect(askCutoff(new Date(2026, 11, 8, 8, 0)).getTime()).toBe(at(8));
    expect(askCutoff(new Date(2026, 11, 8, 7, 59)).getTime()).toBe(at(0));
  });
  it("label is tomorrow Mon-Thu and Monday Fri-Sun", () => {
    const day = (d: number) => new Date(2026, 11, d, 12); /* Dec 7 = Mon ... Dec 13 = Sun */
    expect([7, 8, 9, 10].map((d) => waitUntilLabel(day(d)))).toEqual(["tomorrow", "tomorrow", "tomorrow", "tomorrow"]);
    expect([11, 12, 13].map((d) => waitUntilLabel(day(d)))).toEqual(["Monday", "Monday", "Monday"]);
  });
});

describe("ask box: what's left today", () => {
  it("counts every thread by bucket in the approved order, plus follow-ups", () => {
    const threads = [t({ id: "1", bucket: "GENERAL" }), t({ id: "2", bucket: "QUOTE_NEEDED" }), t({ id: "3", bucket: "QUOTE_NEEDED", followUp: true }), t({ id: "4", bucket: "ORDER" })];
    const r = leftToday(threads, 2);
    expect(r.total).toBe(4);
    expect(r.followUpsToday).toBe(1);
    expect(r.followUpsToApprove).toBe(2);
    expect(r.byBucket).toEqual([{ bucket: "QUOTE_NEEDED", count: 2 }, { bucket: "ORDER", count: 1 }, { bucket: "GENERAL", count: 1 }]);
  });
  it("is empty when nothing is left", () => {
    expect(leftToday([], 0)).toEqual({ total: 0, followUpsToday: 0, followUpsToApprove: 0, byBucket: [] });
  });
});

describe("ask box: new since this morning", () => {
  it("only threads still waiting on Abu with a customer message after 8:00 AM, newest first", () => {
    const threads = [
      t({ id: "old", lastInboundMs: at(7, 59) }),
      t({ id: "exact", lastInboundMs: at(8, 0) }),
      t({ id: "a", lastInboundMs: at(9, 30) }),
      t({ id: "b", lastInboundMs: at(13, 0) }),
      t({ id: "fu", followUp: true, lastInboundMs: at(10, 0) }),
      t({ id: "none", lastInboundMs: null }),
    ];
    expect(newSinceMorning(threads, NOW).map((x) => x.id)).toEqual(["b", "a"]);
  });
  it("before 8:00 AM it counts from midnight", () => {
    const early = new Date(2026, 11, 8, 7, 0);
    expect(newSinceMorning([t({ id: "x", lastInboundMs: at(0, 30) }), t({ id: "y", lastInboundMs: at(-1, 0) })], early).map((x) => x.id)).toEqual(["x"]);
  });
});

describe("ask box: what should I start with", () => {
  it("follows bucket order, then red first, then longest waiting", () => {
    const threads = [
      t({ id: "gen", bucket: "GENERAL", waitHours: 50, red: true }),
      t({ id: "ord-short", bucket: "ORDER", waitHours: 2 }),
      t({ id: "ord-red", bucket: "ORDER", waitHours: 1, red: true }),
      t({ id: "ord-long", bucket: "ORDER", waitHours: 30 }),
      t({ id: "q", bucket: "QUOTE_NEEDED", waitHours: 3, red: true }),
      t({ id: "art", bucket: "ARTWORK", waitHours: 4 }),
    ];
    const r = startWith(threads);
    expect(r.first!.id).toBe("q");
    expect(r.then.map((x) => x.id)).toEqual(["ord-red", "ord-long"]);
  });
  it("puts returned follow-ups ahead of other reds inside the same bucket", () => {
    const threads = [t({ id: "red", bucket: "QUOTE_NEEDED", red: true, waitHours: 40 }), t({ id: "fu", bucket: "QUOTE_NEEDED", red: true, followUp: true, waitHours: 0 })];
    expect(startWith(threads).first!.id).toBe("fu");
  });
  it("never suggests FYI unless nothing else is left", () => {
    expect(startWith([t({ id: "f", bucket: "FYI" }), t({ id: "b", bucket: "BILLS" })]).first!.id).toBe("b");
    expect(startWith([t({ id: "f", bucket: "FYI" })]).first!.id).toBe("f");
    expect(startWith([])).toEqual({ first: null, then: [] });
  });
});

describe("ask box: what can wait", () => {
  it("not red, not Order related, under 24 business hours", () => {
    const threads = [
      t({ id: "ok-gen", bucket: "GENERAL", waitHours: 5 }),
      t({ id: "ok-bill", bucket: "BILLS", waitHours: 23.9 }),
      t({ id: "ok-fyi", bucket: "FYI", waitHours: 2 }),
      t({ id: "red", bucket: "GENERAL", red: true, waitHours: 5 }),
      t({ id: "order", bucket: "ORDER", waitHours: 1 }),
      t({ id: "old-art", bucket: "ARTWORK", waitHours: 24 }),
      t({ id: "old-fyi", bucket: "FYI", waitHours: 400 }),
      t({ id: "fu", bucket: "GENERAL", followUp: true, red: true, waitHours: 0 }),
    ];
    expect(canWait(threads).map((x) => x.id)).toEqual(["ok-gen", "ok-bill", "old-fyi", "ok-fyi"]);
  });
});
