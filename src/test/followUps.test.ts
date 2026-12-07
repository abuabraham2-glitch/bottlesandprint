import { describe, expect, it } from "vitest";
import {
  FOLLOW_UP_TEMPLATES,
  getDueFollowUps,
  type FollowUpRecord,
  type InboundEmail,
  type QuotedEmail,
} from "@/lib/followUps";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW_MS = new Date("2026-12-06T12:00:00.000Z").getTime();
const daysAgo = (days: number) => new Date(NOW_MS - days * DAY_MS).toISOString();

const quote = (overrides: Partial<QuotedEmail> = {}): QuotedEmail => ({
  id: "quote-1",
  from_email: "customer@example.com",
  from_name: "Customer",
  subject: "Your quote",
  gmail_id: "gmail-quote-1",
  thread_id: "thread-1",
  quoted_at: daysAgo(7),
  ...overrides,
});

const inbound = (overrides: Partial<InboundEmail> = {}): InboundEmail => ({
  from_email: "customer@example.com",
  created_at: daysAgo(6),
  gmail_id: "gmail-reply-1",
  status: "pending",
  ...overrides,
});

const record = (overrides: Partial<FollowUpRecord> = {}): FollowUpRecord => ({
  email_id: "quote-1",
  follow_up_number: 1,
  sent_at: null,
  cancelled: false,
  ...overrides,
});

describe("getDueFollowUps", () => {
  it("uses the seven-day and twenty-one-day touch thresholds", () => {
    expect(getDueFollowUps([quote({ quoted_at: daysAgo(6) })], [], [], NOW_MS)).toEqual([]);

    const touchOne = getDueFollowUps([quote()], [], [], NOW_MS);
    expect(touchOne).toHaveLength(1);
    expect(touchOne[0]).toMatchObject({ touch: 1, daysSince: 7, text: FOLLOW_UP_TEMPLATES[1] });

    const touchTwo = getDueFollowUps([quote({ quoted_at: daysAgo(21) })], [], [], NOW_MS);
    expect(touchTwo).toHaveLength(1);
    expect(touchTwo[0]).toMatchObject({ touch: 2, daysSince: 21, text: FOLLOW_UP_TEMPLATES[2] });
  });

  it("suppresses touch one when sent, then allows touch two at twenty-one days", () => {
    const sentTouchOne = record({ sent_at: daysAgo(1) });
    expect(
      getDueFollowUps([quote({ quoted_at: daysAgo(10) })], [], [sentTouchOne], NOW_MS),
    ).toEqual([]);

    const result = getDueFollowUps(
      [quote({ quoted_at: daysAgo(21) })],
      [],
      [sentTouchOne],
      NOW_MS,
    );
    expect(result).toHaveLength(1);
    expect(result[0].touch).toBe(2);
  });

  it("suppresses touch one when cancelled", () => {
    const cancelledTouchOne = record({ cancelled: true });
    expect(
      getDueFollowUps([quote({ quoted_at: daysAgo(10) })], [], [cancelledTouchOne], NOW_MS),
    ).toEqual([]);
  });

  it("suppresses everything when touch two is handled, even if touch one is unhandled", () => {
    const handledTouchTwo = record({ follow_up_number: 2, sent_at: daysAgo(1) });
    expect(
      getDueFollowUps([quote({ quoted_at: daysAgo(25) })], [], [handledTouchTwo], NOW_MS),
    ).toEqual([]);
  });

  it("does not let an unsent, uncancelled record block touch one", () => {
    const result = getDueFollowUps(
      [quote({ quoted_at: daysAgo(10) })],
      [],
      [record()],
      NOW_MS,
    );
    expect(result).toHaveLength(1);
    expect(result[0].touch).toBe(1);
  });

  it("stops follow-ups after a same-address reply with different letter case", () => {
    const reply = inbound({ from_email: "CUSTOMER@EXAMPLE.COM" });
    expect(getDueFollowUps([quote()], [reply], [], NOW_MS)).toEqual([]);
  });

  it("does not stop follow-ups for a reply dated before the quote", () => {
    const earlierReply = inbound({ created_at: daysAgo(8) });
    const result = getDueFollowUps([quote()], [earlierReply], [], NOW_MS);
    expect(result).toHaveLength(1);
    expect(result[0].touch).toBe(1);
  });

  it("does not stop follow-ups for a later inbound from Abu", () => {
    const abuReply = inbound({ from_email: "abu@bottlesandprint.com" });
    const result = getDueFollowUps([quote()], [abuReply], [], NOW_MS);
    expect(result).toHaveLength(1);
  });

  it("does not stop follow-ups for a manual inbound Gmail ID", () => {
    const manualReply = inbound({ gmail_id: "manual-reply-1" });
    const result = getDueFollowUps([quote()], [manualReply], [], NOW_MS);
    expect(result).toHaveLength(1);
  });

  it("an inbound reply with a null gmail_id removes the follow-up", () => {
    expect(getDueFollowUps([quote()], [inbound({ gmail_id: null })], [], NOW_MS)).toEqual([]);
    expect(getDueFollowUps([quote()], [inbound({ gmail_id: "" })], [], NOW_MS)).toEqual([]);
  });

  it("returns nothing for a quote older than thirty days", () => {
    expect(
      getDueFollowUps([quote({ quoted_at: daysAgo(31) })], [], [], NOW_MS),
    ).toEqual([]);
  });

  it("returns nothing for manual or empty quote Gmail IDs", () => {
    const quotes = [
      quote({ gmail_id: "manual-123" }),
      quote({ id: "quote-2", gmail_id: "" }),
    ];
    expect(getDueFollowUps(quotes, [], [], NOW_MS)).toEqual([]);
  });

  it("returns two due quotes oldest first", () => {
    const newer = quote({ id: "newer", quoted_at: daysAgo(7) });
    const older = quote({ id: "older", quoted_at: daysAgo(20) });
    const result = getDueFollowUps([newer, older], [], [], NOW_MS);
    expect(result.map((item) => item.email.id)).toEqual(["older", "newer"]);
  });

  it("does not start the touch two template with Hi", () => {
    expect(FOLLOW_UP_TEMPLATES[2].startsWith("Hi")).toBe(false);
  });
});
