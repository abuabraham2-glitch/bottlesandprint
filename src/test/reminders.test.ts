import { describe, expect, it, vi } from "vitest";
import { getThreadReminder, isReminderDormant, reminderOptions, setThreadReminder } from "@/lib/reminders";
import { countNeedsReplyThreads } from "@/lib/emailHelpers";

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));

describe("thread reminders", () => {
  it("uses only the newest row, regardless of array order or status", () => {
    const rows = [
      { created_at: "2026-12-08", remind_on: "2026-12-20", status: "resolved" },
      { created_at: "2026-12-01", remind_on: "2026-12-12", status: "waiting" },
    ];
    expect(getThreadReminder(rows)).toBe("2026-12-20");
  });
  it("a newer customer reply without a date cancels the reminder", () => {
    expect(getThreadReminder([
      { created_at: "2026-12-01", remind_on: "2026-12-20" },
      { created_at: "2026-12-08", remind_on: null },
    ])).toBeNull();
  });
  it("today is due, never dormant; only future dates are dormant", () => {
    expect(isReminderDormant("2026-12-08", "2026-12-08")).toBe(false);
    expect(isReminderDormant("2026-12-07", "2026-12-08")).toBe(false);
    expect(isReminderDormant("2026-12-09", "2026-12-08")).toBe(true);
  });
  it("no reminders (including legacy rows) are never dormant", () => {
    expect(getThreadReminder([])).toBeNull();
    expect(isReminderDormant(getThreadReminder([{ created_at: "2026-12-08" }]), "2026-12-08")).toBe(false);
  });
  it("offers fixed local-date week and calendar-month options", () => {
    expect(reminderOptions(new Date(2026, 11, 8, 18))).toEqual([
      { label: "In 1 week", date: "2026-12-15" },
      { label: "In 2 weeks", date: "2026-12-22" },
      { label: "In 1 month", date: "2027-01-08" },
      { label: "In 3 months", date: "2027-03-08" },
    ]);
    expect(reminderOptions(new Date(2026, 0, 31))[2].date).toBe("2026-02-28");
  });
  it("keeps the no-reminder count identical and excludes only dormant threads", () => {
    const rows = [
      { status: "pending", direction: "inbound", thread_id: "a", created_at: "2026-12-08" },
      { status: "needs_response", direction: null, thread_id: "b", created_at: "2026-12-07" },
      { status: "pending", direction: "inbound", thread_id: "c", created_at: "2026-12-01" },
      { status: "approved_sent", direction: "outbound", thread_id: "c", created_at: "2026-12-02" },
      { status: "pending", direction: null, thread_id: null, created_at: "2026-12-08" },
    ];
    expect(countNeedsReplyThreads(rows, "2026-12-08")).toBe(3);
    expect(countNeedsReplyThreads(rows.map((r) => ({ ...r, remind_on: null })), "2026-12-08")).toBe(3);
    expect(countNeedsReplyThreads(rows.map((r) => ({ ...r, remind_on: r.thread_id === "a" ? "2026-12-09" : null })), "2026-12-08")).toBe(2);
    expect(countNeedsReplyThreads(rows.map((r) => ({ ...r, remind_on: "2026-12-08" })), "2026-12-08")).toBe(4);
  });
  it("sidebar uses newest rows across all statuses for dormancy and reply cancellation", () => {
    const older = { status: "pending", direction: "inbound", thread_id: "a", created_at: "2026-12-01", remind_on: "2026-12-09" };
    const newest = { status: "resolved", direction: "inbound", thread_id: "a", created_at: "2026-12-08", remind_on: null };
    expect(countNeedsReplyThreads([older, newest], "2026-12-08")).toBe(1);
    expect(countNeedsReplyThreads([older, { ...newest, remind_on: "2026-12-10" }], "2026-12-08")).toBe(0);
  });
  it("sets every thread row and clears both fields for standalone emails", async () => {
    const eq = vi.fn().mockResolvedValue({ error: null });
    const update = vi.fn().mockReturnValue({ eq });
    mocks.from.mockReturnValue({ update });
    expect(await setThreadReminder({ id: "a", thread_id: "thread" }, "2026-12-15")).toBe(true);
    expect(update).toHaveBeenLastCalledWith({ remind_on: "2026-12-15", remind_set_at: expect.any(String) });
    expect(eq).toHaveBeenLastCalledWith("thread_id", "thread");
    expect(await setThreadReminder({ id: "a", thread_id: "" }, null)).toBe(true);
    expect(update).toHaveBeenLastCalledWith({ remind_on: null, remind_set_at: null });
    expect(eq).toHaveBeenLastCalledWith("id", "a");
    eq.mockResolvedValueOnce({ error: new Error("failed") });
    expect(await setThreadReminder({ id: "a", thread_id: null }, null)).toBe(false);
    eq.mockRejectedValueOnce(new Error("offline"));
    expect(await setThreadReminder({ id: "a", thread_id: null }, null)).toBe(false);
  });
});