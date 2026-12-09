import { describe, it, expect } from "vitest";
import { rowLocationLabel, locateThread, type LocationRow } from "@/lib/emailLocation";

const jimelo: LocationRow = { id: "j1", thread_id: "tj", status: "needs_response", bucket: "QUOTE_NEEDED", tier: "TIER_2", category: "SALES", direction: "inbound" };
const relayfi: LocationRow = { id: "r1", thread_id: "tr", status: "resolved", bucket: "FYI", tier: "SPAM", category: "SPAM", direction: "inbound" };

describe("rowLocationLabel", () => {
  it("labels a quote request with its bucket", () => {
    expect(rowLocationLabel(jimelo)).toBe("Needs My Reply, Quotes needed");
  });
  it("labels spam stored as resolved as Spam, not Archive", () => {
    expect(rowLocationLabel(relayfi)).toBe("Spam");
  });
  it("labels deleted as Trash even when also spam", () => {
    expect(rowLocationLabel({ ...relayfi, status: "deleted" })).toBe("Trash");
  });
  it("labels archived and resolved as Archive", () => {
    expect(rowLocationLabel({ status: "archived" })).toBe("Archive");
    expect(rowLocationLabel({ status: "resolved", tier: "TIER_2" })).toBe("Archive");
  });
  it("falls back to General inquiries when bucket is empty or unknown", () => {
    expect(rowLocationLabel({ status: "pending", bucket: null })).toBe("Needs My Reply, General inquiries");
    expect(rowLocationLabel({ status: "needs_response", bucket: "WHATEVER" })).toBe("Needs My Reply, General inquiries");
  });
  it("labels waiting and sent rows", () => {
    expect(rowLocationLabel({ status: "waiting" })).toBe("Waiting on Them");
    expect(rowLocationLabel({ status: "approved_sent", direction: "outbound" })).toBe("Sent");
  });
  it("returns null when nothing fits", () => {
    expect(rowLocationLabel({ status: null })).toBeNull();
  });
});

describe("locateThread", () => {
  const needs: LocationRow[] = [jimelo];
  const reminders: LocationRow[] = [{ id: "w1", thread_id: "tw", status: "approved_sent", direction: "outbound" }];

  it("finds a thread in Needs My Reply with its bucket and the list entry to open", () => {
    const older: LocationRow = { id: "j0", thread_id: "tj", status: "resolved" };
    const loc = locateThread(older, needs, reminders);
    expect(loc).toEqual({ kind: "needs_reply", bucket: "QUOTE_NEEDED", open: jimelo });
  });
  it("uses the id when a row has no thread id", () => {
    const solo: LocationRow = { id: "s1", thread_id: null, status: "needs_response", bucket: "ORDER" };
    expect(locateThread(solo, [solo], [])).toEqual({ kind: "needs_reply", bucket: "ORDER", open: solo });
  });
  it("sends spam to the Spam tab and deleted to Trash before anything else", () => {
    expect(locateThread(relayfi, [{ ...relayfi }], [])).toEqual({ kind: "spam" });
    expect(locateThread({ ...jimelo, status: "deleted" }, needs, [])).toEqual({ kind: "trash" });
  });
  it("finds reminder threads", () => {
    const sent: LocationRow = { id: "w0", thread_id: "tw", status: "approved_sent" };
    expect(locateThread(sent, needs, reminders)).toEqual({ kind: "reminders", open: reminders[0] });
  });
  it("falls back to Archive", () => {
    expect(locateThread({ id: "a1", thread_id: "ta", status: "archived" }, needs, reminders)).toEqual({ kind: "archive" });
  });
});
