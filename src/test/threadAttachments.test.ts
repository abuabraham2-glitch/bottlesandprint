import { describe, expect, it } from "vitest";
import { threadAttachments } from "@/components/inbox/InboxHelpers";

const msg = (time: string, files: any[], extra: any = {}) => ({
  status: "needs_response",
  original_sent_at: time,
  attachments: JSON.stringify(files),
  ...extra,
});
const names = (rows: any[]) => threadAttachments(rows).map((a) => a.name);

describe("threadAttachments", () => {
  it("finds a file on any message in the conversation", () => {
    expect(names([msg("2026-12-30T05:54:28Z", []), msg("2026-12-30T05:59:32Z", [{ name: "a.pdf", size: 9 }], { status: "resolved" })])).toEqual(["a.pdf"]);
  });
  it("lists the newest message's files first", () => {
    expect(names([msg("2026-12-01T00:00:00Z", [{ name: "old.pdf", size: 1 }]), msg("2026-12-02T00:00:00Z", [{ name: "new.pdf", size: 2 }])])).toEqual(["new.pdf", "old.pdf"]);
  });
  it("counts the same file once but keeps a changed version", () => {
    const rows = [msg("2026-12-01T00:00:00Z", [{ name: "art.pdf", size: 1 }]), msg("2026-12-02T00:00:00Z", [{ name: "art.pdf", size: 1 }]), msg("2026-12-03T00:00:00Z", [{ name: "art.pdf", size: 5 }])];
    expect(threadAttachments(rows)).toHaveLength(2);
  });
  it("skips deleted messages and handles no attachments", () => {
    expect(names([msg("2026-12-01T00:00:00Z", [{ name: "x.pdf", size: 1 }], { status: "deleted" }), { status: "pending", attachments: null }])).toEqual([]);
  });
});
