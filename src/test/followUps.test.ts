import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  FOLLOW_UP_TEMPLATES,
  getDueFollowUps,
  followUpSubject,
  followUpTextToHtml,
  type FollowUpRecord,
  type InboundEmail,
  type QuotedEmail,
} from "@/lib/followUps";
import { sendFollowUp, skipFollowUp } from "@/lib/followUpActions";

const mocks = vi.hoisted(() => ({ send: vi.fn(), insert: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/emailData", () => ({ sendEmailViaWebhook: mocks.send }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));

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

describe("follow-up formatting", () => {
  it("escapes ampersands and turns newlines into HTML breaks", () => {
    expect(followUpTextToHtml("Bottles & Print\nline")).toBe("Bottles &amp; Print<br>line");
  });
  it("escapes angle brackets", () => {
    expect(followUpTextToHtml("<b>")).toBe("&lt;b&gt;");
  });
  it("prefixes a subject without Re", () => {
    expect(followUpSubject("Quote request")).toBe("Re: Quote request");
  });
  it("preserves existing reply subjects, including case and whitespace", () => {
    expect(followUpSubject("Re: Quote request")).toBe("Re: Quote request");
    expect(followUpSubject("re: x")).toBe("re: x");
    expect(followUpSubject("  RE: x")).toBe("  RE: x");
  });
  it("uses the default subject when absent or empty", () => {
    expect(followUpSubject(null)).toBe("Re: Your Quote");
    expect(followUpSubject("")).toBe("Re: Your Quote");
    expect(followUpSubject("  ")).toBe("Re: Your Quote");
  });
});

describe("follow-up actions", () => {
  const item = () => ({ email: quote(), touch: 1 as const, daysSince: 7, text: "Bottles & Print" });
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.from.mockReturnValue({ insert: mocks.insert });
    mocks.insert.mockResolvedValue({ error: null });
    mocks.send.mockResolvedValue({ gmail_message_id: "sent-gmail-id" });
  });
  it("sends without email_id and records the follow-up before outbound history", async () => {
    await sendFollowUp(item(), "Bottles & Print");
    expect(mocks.send).toHaveBeenCalledWith({ to_email: "customer@example.com", subject: "Re: Your quote",
      draft: "Bottles &amp; Print", gmail_id: "gmail-quote-1", attachments: [] });
    expect(mocks.from.mock.calls).toEqual([["follow_ups"], ["emails"]]);
    expect(mocks.insert.mock.calls[0][0]).toMatchObject({ email_id: "quote-1", follow_up_number: 1,
      sent: true, sent_at: expect.any(String), cancelled: false });
    expect(mocks.insert.mock.calls[1][0]).toMatchObject({ gmail_id: "sent-gmail-id", thread_id: "thread-1",
      direction: "outbound", status: "approved_sent", body: "Bottles &amp; Print" });
  });
  it("writes nothing when sending fails", async () => {
    mocks.send.mockRejectedValue(new Error("Send failed"));
    await expect(sendFollowUp(item(), item().text)).rejects.toThrow("Send failed");
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("retries recording once without re-sending", async () => {
    mocks.insert.mockResolvedValueOnce({ error: new Error("Record failed") });
    await sendFollowUp(item(), item().text);
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.from.mock.calls).toEqual([["follow_ups"], ["follow_ups"], ["emails"]]);
  });
  it("reports SENT_NOT_RECORDED after two recording failures", async () => {
    mocks.insert.mockResolvedValue({ error: new Error("Record failed") });
    await expect(sendFollowUp(item(), item().text)).rejects.toThrow(/^SENT_NOT_RECORDED/);
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.insert).toHaveBeenCalledTimes(2);
    expect(mocks.from).not.toHaveBeenCalledWith("emails");
  });
  it("ignores a failed outbound history insert after recording the send", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.insert.mockResolvedValueOnce({ error: null }).mockRejectedValueOnce(new Error("History failed"));
    await expect(sendFollowUp(item(), item().text)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
  it("records skip as cancelled and unsent without sending", async () => {
    await skipFollowUp(item());
    expect(mocks.insert).toHaveBeenCalledWith({ email_id: "quote-1", follow_up_number: 1,
      client_email: "customer@example.com", client_name: "Customer", subject: "Your quote",
      sent: false, sent_at: null, cancelled: true });
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("propagates skip errors", async () => {
    mocks.insert.mockResolvedValue({ error: new Error("Skip failed") });
    await expect(skipFollowUp(item())).rejects.toThrow("Skip failed");
  });
});
