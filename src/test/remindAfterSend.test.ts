import { describe, expect, it, vi, beforeEach } from "vitest";
import { applyRemindAfterSend } from "@/components/inbox/RemindAfterSend";

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));

function wireSupabase() {
  const eq = vi.fn().mockResolvedValue({ error: null });
  const update = vi.fn().mockReturnValue({ eq });
  mocks.from.mockReturnValue({ update });
  return { update, eq };
}

describe("applyRemindAfterSend", () => {
  beforeEach(() => vi.clearAllMocks());

  it("threaded reply: writes once, keyed on thread_id", async () => {
    const { update, eq } = wireSupabase();
    const ok = await applyRemindAfterSend({ id: "orig", thread_id: "T1" }, { id: "sent", thread_id: "T1" }, "2026-12-23");
    expect(ok).toBe(true);
    expect(update).toHaveBeenCalledTimes(1);
    expect(eq).toHaveBeenLastCalledWith("thread_id", "T1");
    expect(update).toHaveBeenLastCalledWith({ remind_on: "2026-12-23", remind_set_at: expect.any(String) });
  });

  it("standalone reply: writes on BOTH the original and the sent row", async () => {
    const { update, eq } = wireSupabase();
    const ok = await applyRemindAfterSend({ id: "orig", thread_id: null }, { id: "sent", thread_id: null }, "2026-12-23");
    expect(ok).toBe(true);
    expect(update).toHaveBeenCalledTimes(2);
    expect(eq.mock.calls).toEqual([["id", "orig"], ["id", "sent"]]);
  });

  it("standalone with no sent row: still writes the original once", async () => {
    const { update } = wireSupabase();
    const ok = await applyRemindAfterSend({ id: "orig", thread_id: "" }, null, "2026-12-23");
    expect(ok).toBe(true);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("returns false if a write fails (so the UI can warn)", async () => {
    const eq = vi.fn().mockResolvedValue({ error: new Error("db down") });
    mocks.from.mockReturnValue({ update: vi.fn().mockReturnValue({ eq }) });
    const ok = await applyRemindAfterSend({ id: "orig", thread_id: "T1" }, null, "2026-12-23");
    expect(ok).toBe(false);
  });
});
