import { beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
const session = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn(), auth: { getSession: session } } }));

import * as accounting from "@/lib/quickbooks";

const reply = (ok: boolean, body: unknown) => ({ ok, status: ok ? 200 : 500, json: async () => body });
const fetchMock = vi.fn();

beforeEach(() => {
  toast.success.mockClear();
  toast.error.mockClear();
  toast.warning.mockClear();
  fetchMock.mockReset();
  session.mockResolvedValue({ data: { session: { access_token: "user-token" } } });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("Money Slate is the only accounting system", () => {
  it("has no QuickBooks functions left", () => {
    expect(Object.keys(accounting).filter((k) => /QB/i.test(k))).toEqual([]);
  });

  it("sends an invoice once, to Money Slate only", async () => {
    fetchMock.mockResolvedValue(reply(true, { success: true, invoice_number: "1377", existing: false }));
    expect(await accounting.pushToMoneySlate({ action: "create_invoice", request_id: "r1" })).toEqual({
      number: "1377",
      existing: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/functions\/v1\/money-slate$/);
    expect(init.headers.Authorization).toBe("Bearer user-token");
    expect(init.headers["X-API-Key"]).toBeUndefined();
    expect(toast.success).toHaveBeenCalledWith("Created in Money Slate (1377)");
  });

  it("says so when an earlier click already made it", async () => {
    fetchMock.mockResolvedValue(reply(true, { success: true, po_number: "1391", existing: true }));
    expect(await accounting.pushToMoneySlate({ action: "create_vendor_po", request_id: "r1" })).toEqual({
      number: "1391",
      existing: true,
    });
    expect(toast.warning.mock.calls[0][0]).toMatch(/already had this one \(1391\)/);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("shows an error when a push fails", async () => {
    fetchMock.mockResolvedValue(reply(false, { error: "Client not found" }));
    expect(await accounting.pushToMoneySlate({ action: "create_invoice" })).toBeNull();
    expect(toast.error).toHaveBeenCalledWith("Money Slate push failed: Client not found");
  });

  it("saves a client silently when it works", async () => {
    fetchMock.mockResolvedValue(reply(true, { success: true }));
    expect(await accounting.pushClientToMoneySlate({ id: "c1", company: "Test Co", ap_email: "ap@test.co" })).toBe(true);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ action: "create_customer", external_id: "c1", ap_contact: { email: "ap@test.co" } });
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("says so once when a client save does not reach Money Slate", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    expect(await accounting.pushClientToMoneySlate({ id: "c1", company: "Test Co" })).toBe(false);
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error.mock.calls[0][0]).toMatch(/Money Slate did not update/);
  });
});

describe("the Money Slate key stays out of the browser", () => {
  it("sends nothing when signed out", async () => {
    session.mockResolvedValue({ data: { session: null } });
    expect(await accounting.pushToMoneySlate({ action: "create_invoice" })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is not in any app file, and no app file calls Money Slate directly", () => {
    const files = import.meta.glob(["/src/**/*.{ts,tsx}", "!/src/test/**"], { query: "?raw", import: "default", eager: true });
    expect(Object.keys(files).length).toBeGreaterThan(50);
    const bad = Object.entries(files).filter(([, code]) => /X-API-Key|moneyslate\.lovable\.app\/api/i.test(String(code)));
    expect(bad.map(([name]) => name)).toEqual([]);
  });
});

describe("status checks", () => {
  const answer = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });

  it("asks about an invoice and a PO by number", async () => {
    fetchMock.mockResolvedValue(answer(200, { success: true, sent: true, date_sent: "2026-12-27", paid: false, status: "sent" }));
    expect(await accounting.getMoneySlateStatus("invoice", "1379")).toEqual({
      found: true, sent: true, sentAt: "2026-12-27", paid: false, status: "sent",
    });
    await accounting.getMoneySlateStatus("po", "1390");
    expect(fetchMock.mock.calls.map((c) => JSON.parse(c[1].body))).toEqual([
      { action: "status", invoice_number: "1379" },
      { action: "status", po_number: "1390" },
    ]);
  });

  it("tells a missing invoice apart from a broken connection", async () => {
    fetchMock.mockResolvedValue(answer(404, { success: false, error: "Invoice not found" }));
    expect((await accounting.getMoneySlateStatus("invoice", "9")).found).toBe(false);
    fetchMock.mockResolvedValue(answer(404, { code: "NOT_FOUND", message: "Requested function was not found" }));
    await expect(accounting.getMoneySlateStatus("invoice", "9")).rejects.toThrow("Money Slate answered 404");
  });

  it("shows the reason when the key is refused", async () => {
    fetchMock.mockResolvedValue(answer(502, { success: false, error: "Money Slate refused the key" }));
    await expect(accounting.getMoneySlateStatus("invoice", "9")).rejects.toThrow("Money Slate refused the key");
  });
});
