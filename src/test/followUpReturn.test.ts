import { describe, expect, it } from "vitest";
import type { Email } from "@/lib/emailData";
import {
  buildNeedsReplyEmails,
  computeWaitingThreadIds,
  countNeedsReplyThreads,
  getDueFollowUps,
} from "@/lib/emailHelpers";
import { getThreadReminder, isReminderDormant } from "@/lib/reminders";

const TODAY = "2026-12-08";
const row = (r: Record<string, unknown>) => ({ remind_on: undefined, ...r }) as any;
const asEmails = (rows: any[]) => rows as unknown as Email[];

/* Frozen copy of the ORIGINAL needsReplyEmails logic from Inbox.tsx (before Step 4).
   It is the oracle: with no reminders, the new list must match it exactly. */
function legacyNeedsReply(allEmails: Email[], todayStr: string): Email[] {
  const waitingThreadIds = computeWaitingThreadIds(allEmails);
  const threadEmailsMap = new Map<string, Email[]>();
  allEmails.forEach((e) => {
    if (!e.thread_id) return;
    const arr = threadEmailsMap.get(e.thread_id);
    if (arr) arr.push(e);
    else threadEmailsMap.set(e.thread_id, [e]);
  });
  const getTime = (e: Email) => new Date(e.created_at || 0).getTime();
  const matches = allEmails.filter(
    (e) =>
      (e.status === "pending" || e.status === "needs_response") &&
      ((e as any).direction === "inbound" || !(e as any).direction) &&
      (!e.thread_id || !waitingThreadIds.has(e.thread_id)) &&
      !isReminderDormant(getThreadReminder(e.thread_id ? threadEmailsMap.get(e.thread_id) || [e] : [e]), todayStr),
  );
  const latestByThread = new Map<string, Email>();
  const result: Email[] = [];
  matches
    .slice()
    .sort((a, b) => getTime(b) - getTime(a))
    .forEach((e) => {
      if (!e.thread_id) result.push(e);
      else if (!latestByThread.has(e.thread_id)) latestByThread.set(e.thread_id, e);
    });
  latestByThread.forEach((e) => result.push(e));
  return result.sort((a, b) => getTime(b) - getTime(a));
}

const customer = { from_name: "Terry", from_email: "terry@client.com", direction: "inbound" };
const abu = { from_name: "Abu Mathew Abraham", from_email: "abu@bottlesandprint.com", direction: "outbound" };

const noReminders = [
  row({ id: "a1", thread_id: "a", status: "pending", created_at: "2026-12-08T09:00:00Z", ...customer }),
  row({ id: "b1", thread_id: "b", status: "needs_response", created_at: "2026-12-07T09:00:00Z", from_email: "b@client.com", direction: null }),
  row({ id: "c1", thread_id: "c", status: "pending", created_at: "2026-12-01T09:00:00Z", ...customer }),
  row({ id: "c2", thread_id: "c", status: "approved_sent", created_at: "2026-12-02T09:00:00Z", ...abu }),
  row({ id: "n1", thread_id: null, status: "pending", created_at: "2026-12-06T09:00:00Z", from_email: "n@client.com", direction: null }),
  row({ id: "d1", thread_id: "d", status: "resolved", created_at: "2026-11-20T09:00:00Z", ...customer }),
  row({ id: "d2", thread_id: "d", status: "approved_sent", created_at: "2026-11-21T09:00:00Z", ...abu }),
  row({ id: "e1", thread_id: "e", status: "waiting", created_at: "2026-12-04T09:00:00Z", ...customer }),
  row({ id: "o1", thread_id: null, status: "approved_sent", created_at: "2026-12-03T09:00:00Z", ...abu }),
  { id: "legacy1", thread_id: "g", status: "pending", created_at: "2026-12-05T09:00:00Z", from_email: "g@client.com" },
];

const withReminders = [
  /* f: sent quote, reminder due today -> RETURNS */
  row({ id: "f1", thread_id: "f", status: "resolved", created_at: "2026-12-01T09:00:00Z", bucket: "QUOTE_NEEDED", subject: "Quote 2500", to_recipients: "abu@bottlesandprint.com, pat@client.com", cc_recipients: "lee@client.com", draft_response: "old draft", ...customer, remind_on: TODAY }),
  row({ id: "f2", thread_id: "f", status: "approved_sent", created_at: "2026-12-02T09:00:00Z", subject: "Re: Quote 2500", to_recipients: "terry@client.com", draft_response: "SENT TEXT", gmail_id: "g-f2", ...abu, remind_on: TODAY }),
  /* h: reminder is in the future -> stays hidden */
  row({ id: "h1", thread_id: "h", status: "resolved", created_at: "2026-12-01T09:00:00Z", ...customer, remind_on: "2026-12-09" }),
  row({ id: "h2", thread_id: "h", status: "approved_sent", created_at: "2026-12-02T09:00:00Z", ...abu, remind_on: "2026-12-09" }),
  /* i: customer replied after the reminder was set -> normal row, once */
  row({ id: "i1", thread_id: "i", status: "approved_sent", created_at: "2026-12-01T09:00:00Z", ...abu, remind_on: TODAY }),
  row({ id: "i2", thread_id: "i", status: "pending", created_at: "2026-12-07T09:00:00Z", ...customer, remind_on: null }),
  /* j: newest sent row is closed (archived) with a stale reminder -> never returns */
  row({ id: "j1", thread_id: "j", status: "resolved", created_at: "2026-12-01T09:00:00Z", ...customer, remind_on: "2026-12-01" }),
  row({ id: "j2", thread_id: "j", status: "resolved", created_at: "2026-12-02T09:00:00Z", ...abu, remind_on: "2026-12-01" }),
  /* k: standalone sent message (no thread), reminder overdue -> RETURNS */
  row({ id: "k1", thread_id: null, status: "approved_sent", created_at: "2026-12-03T09:00:00Z", from_name: "Pat", from_email: "pat@client.com", direction: "outbound", draft_response: "SENT TEXT", remind_on: "2026-12-05" }),
  /* l: received-last with a due reminder -> normal row, once */
  row({ id: "l1", thread_id: "l", status: "pending", created_at: "2026-12-06T09:00:00Z", ...customer, remind_on: TODAY }),
  /* m: moved-to-waiting row with a due reminder -> RETURNS, row unchanged */
  row({ id: "m1", thread_id: "m", status: "waiting", created_at: "2026-12-04T09:00:00Z", draft_response: "parked draft", ...customer, remind_on: TODAY }),
];

describe("Step 4: due reminders return to Needs My Reply", () => {
  it("with NO reminders the list is identical to the original logic and the count is unchanged", () => {
    const emails = asEmails(noReminders);
    expect(getDueFollowUps(noReminders as any, TODAY)).toEqual([]);
    expect(buildNeedsReplyEmails(emails, TODAY).map((e) => e.id)).toEqual(legacyNeedsReply(emails, TODAY).map((e) => e.id));
    expect(buildNeedsReplyEmails(emails, TODAY)).toEqual(legacyNeedsReply(emails, TODAY));
    expect(countNeedsReplyThreads(noReminders as any, TODAY)).toBe(legacyNeedsReply(emails, TODAY).length);
    expect(countNeedsReplyThreads(noReminders as any, TODAY)).toBe(4);
  });

  it("explicit null reminders behave the same as missing ones", () => {
    const nulls = noReminders.map((r) => ({ ...r, remind_on: null }));
    expect(buildNeedsReplyEmails(asEmails(nulls), TODAY)).toEqual(legacyNeedsReply(asEmails(nulls), TODAY));
    expect(countNeedsReplyThreads(nulls as any, TODAY)).toBe(4);
  });

  it("returns only sent-last threads whose reminder is due, never dormant, replied-to or closed ones", () => {
    const keys = getDueFollowUps(withReminders, TODAY).map((f) => f.key).sort();
    expect(keys).toEqual(["f", "k1", "m"]);
  });

  it("list length always equals the sidebar count", () => {
    const emails = asEmails(withReminders);
    const list = buildNeedsReplyEmails(emails, TODAY);
    expect(list.map((e) => e.id).sort()).toEqual(["f2", "i2", "k1", "l1", "m1"]);
    expect(countNeedsReplyThreads(withReminders as any, TODAY)).toBe(list.length);
    const tomorrow = "2026-12-09";
    expect(countNeedsReplyThreads(withReminders as any, tomorrow)).toBe(buildNeedsReplyEmails(emails, tomorrow).length);
  });

  it("a due sent thread shows the customer but keeps the sent row's id, and Reply cannot address Abu or reuse the sent text", () => {
    const f = buildNeedsReplyEmails(asEmails(withReminders), TODAY).find((e) => e.thread_id === "f")!;
    expect(f.id).toBe("f2");
    expect(f.status).toBe("approved_sent");
    expect(f.from_email).toBe("terry@client.com");
    expect(f.from_name).toBe("Terry");
    expect(f.subject).toBe("Quote 2500");
    expect(f.bucket).toBe("QUOTE_NEEDED");
    expect(f.to_recipients).toBe("abu@bottlesandprint.com, pat@client.com");
    expect(f.cc_recipients).toBe("lee@client.com");
    expect(f.draft_response).toBeNull();
  });

  it("a standalone sent message and a moved-to-waiting row come back with an empty draft", () => {
    const list = buildNeedsReplyEmails(asEmails(withReminders), TODAY);
    const k = list.find((e) => e.id === "k1")!;
    expect(k.from_email).toBe("pat@client.com");
    expect(k.draft_response).toBeNull();
    const m = list.find((e) => e.id === "m1")!;
    expect(m.draft_response).toBeNull();
    expect(m.status).toBe("waiting");
  });

  it("does not mutate the stored rows", () => {
    const rows = JSON.parse(JSON.stringify(withReminders));
    buildNeedsReplyEmails(asEmails(rows), TODAY);
    expect(rows).toEqual(JSON.parse(JSON.stringify(withReminders)));
  });

  it("returned follow-ups are listed first, most overdue first, before newer normal rows", () => {
    const ids = buildNeedsReplyEmails(asEmails(withReminders), TODAY).map((e) => e.id);
    expect(ids.slice(0, 3)).toEqual(["k1", "m1", "f2"]);
  });
});

/* Shapes taken from the real data (Dec 8 test). */
const realWorld = [
  /* w: all customer-side rows; newest row is RESOLVED, an older row is 'waiting' */
  row({ id: "w1", thread_id: "w", status: "archived", created_at: "2026-04-30T20:00:00Z", ...customer, remind_on: TODAY }),
  row({ id: "w2", thread_id: "w", status: "waiting", created_at: "2026-07-02T15:00:00Z", draft_response: "parked draft", ...customer, remind_on: TODAY }),
  row({ id: "w3", thread_id: "w", status: "resolved", created_at: "2026-08-01T17:00:00Z", ...customer, remind_on: TODAY }),
  /* x: two sent rows only; newest is ARCHIVED, the older one is still open */
  row({ id: "x1", thread_id: "x", status: "approved_sent", created_at: "2026-04-21T15:00:00Z", from_email: "sydney@client.com", from_name: "Sydney", direction: "outbound", draft_response: "SENT TEXT", remind_on: "2026-12-01" }),
  row({ id: "x2", thread_id: "x", status: "archived", created_at: "2026-05-05T15:00:00Z", from_email: "sydney@client.com", direction: "outbound", remind_on: "2026-12-01" }),
  /* y: an older customer message is still pending, so it already shows as a normal row: never listed twice */
  row({ id: "y1", thread_id: "y", status: "pending", created_at: "2026-11-01T09:00:00Z", ...customer, remind_on: TODAY }),
  row({ id: "y2", thread_id: "y", status: "approved_sent", created_at: "2026-11-02T09:00:00Z", ...abu, remind_on: TODAY }),
  row({ id: "y3", thread_id: "y", status: "resolved", created_at: "2026-11-03T09:00:00Z", ...customer, remind_on: TODAY }),
];

describe("Step 4b: real-data shapes", () => {
  it("uses the latest OPEN message, like the Waiting list, not the newest message overall", () => {
    const due = getDueFollowUps(realWorld, TODAY);
    expect(due.map((f) => f.key)).toEqual(["x", "w"]);
    expect(due.map((f) => f.newest.id)).toEqual(["x1", "w2"]);
  });

  it("lists each thread once, follow-ups first, and the count matches the list", () => {
    const emails = asEmails(realWorld);
    const list = buildNeedsReplyEmails(emails, TODAY);
    expect(list.map((e) => e.id)).toEqual(["x1", "w2", "y1"]);
    expect(countNeedsReplyThreads(realWorld as any, TODAY)).toBe(3);
    expect(list.find((e) => e.id === "w2")!.draft_response).toBeNull();
    expect(list.find((e) => e.id === "x1")!.draft_response).toBeNull();
    expect(list.find((e) => e.id === "x1")!.from_email).toBe("sydney@client.com");
  });

  it("returns nothing and changes nothing once the reminders are cleared", () => {
    const cleared = realWorld.map((r) => ({ ...r, remind_on: null }));
    expect(getDueFollowUps(cleared, TODAY)).toEqual([]);
    expect(buildNeedsReplyEmails(asEmails(cleared), TODAY)).toEqual(legacyNeedsReply(asEmails(cleared), TODAY));
  });
});
