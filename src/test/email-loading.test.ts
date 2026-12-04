import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ from: vi.fn(), useQuery: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: mocks.useQuery,
  useMutation: vi.fn(),
  useQueryClient: vi.fn(),
}));

import { useAllEmails, useArchivedEmails, useSpamEmails } from "@/lib/emailData";

function queryReturning(data: unknown[]) {
  const query = {
    select: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    neq: vi.fn().mockReturnThis(),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data, error: null }).then(resolve),
  };
  return query;
}

function options() {
  return mocks.useQuery.mock.calls[0][0] as { enabled?: boolean; queryFn: () => Promise<{ id: string }[]> };
}

beforeEach(() => vi.clearAllMocks());

describe("email loading", () => {
  it("loads active statuses and complete thread history in chunks of 100, deduplicated newest first", async () => {
    const rows = Array.from({ length: 101 }, (_, i) => ({ id: `active-${i}`, thread_id: `thread-${i}`, created_at: "2026-12-01" }));
    rows.push({ id: "standalone", thread_id: "", created_at: "2026-12-04" });
    const active = queryReturning(rows);
    const first = queryReturning([rows[0], { id: "history", thread_id: "thread-0", status: "resolved", created_at: "2026-11-01" }]);
    const last = queryReturning([]);
    mocks.from.mockReturnValueOnce(active).mockReturnValueOnce(first).mockReturnValueOnce(last);
    useAllEmails();
    const result = await options().queryFn();
    expect(active.in).toHaveBeenCalledWith("status", ["pending", "needs_response", "waiting", "approved_sent"]);
    expect(first.in).toHaveBeenCalledWith("thread_id", rows.slice(0, 100).map(r => r.thread_id));
    expect(last.in).toHaveBeenCalledWith("thread_id", ["thread-100"]);
    expect(result).toHaveLength(103);
    expect(result[0].id).toBe("standalone");
    expect(result[result.length - 1].id).toBe("history");
  });

  it("enables archive loading only when requested and loads archived/resolved newest first", async () => {
    const query = queryReturning([{ id: "archived" }]);
    mocks.from.mockReturnValue(query);
    useArchivedEmails(false);
    expect(options().enabled).toBe(false);
    mocks.useQuery.mockClear();
    useArchivedEmails(true);
    expect(options().enabled).toBe(true);
    expect(await options().queryFn()).toEqual([{ id: "archived" }]);
    expect(query.in).toHaveBeenCalledWith("status", ["archived", "resolved"]);
    expect(query.order).toHaveBeenCalledWith("created_at", { ascending: false });
  });

  it("enables spam loading only when requested and excludes deleted emails for all three spam markers", async () => {
    const query = queryReturning([{ id: "spam" }]);
    mocks.from.mockReturnValue(query);
    useSpamEmails(false);
    expect(options().enabled).toBe(false);
    mocks.useQuery.mockClear();
    useSpamEmails(true);
    expect(options().enabled).toBe(true);
    expect(await options().queryFn()).toEqual([{ id: "spam" }]);
    expect(query.or).toHaveBeenCalledWith("status.eq.spam,category.eq.SPAM,tier.eq.SPAM");
    expect(query.neq).toHaveBeenCalledWith("status", "deleted");
    expect(query.order).toHaveBeenCalledWith("created_at", { ascending: false });
  });
});