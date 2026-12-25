import { beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));

import * as accounting from "@/lib/quickbooks";

const reply = (ok: boolean, body: unknown) => ({ ok, status: ok ? 200 : 500, json: async () => body });
const fetchMock = vi.fn();

beforeEach(() => {
  toast.success.mockClear();
  toast.error.mockClear();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("Money Slate is the only accounting system", () => {
  it("has no QuickBooks functions left", () => {
    expect(Object.keys(accounting).filter((k) => /QB/i.test(k))).toEqual([]);
  });

  it("sends an invoice once, to Money Slate only", async () => {
    fetchMock.mockResolvedValue(reply(true, { success: true, invoice_number: "1377" }));
    expect(await accounting.pushToMoneySlate({ action: "create_invoice", invoice_number: "1377" })).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://moneyslate.lovable.app/api/command-center");
    expect(toast.success).toHaveBeenCalledWith("Created in Money Slate (1377)");
  });

  it("shows an error when a push fails", async () => {
    fetchMock.mockResolvedValue(reply(false, { error: "Client not found" }));
    expect(await accounting.pushToMoneySlate({ action: "create_invoice" })).toBe(false);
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
