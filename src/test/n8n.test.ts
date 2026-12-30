import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ session: vi.fn(), error: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: h.session } } }));
vi.mock("sonner", () => ({ toast: { error: h.error } }));

import { callN8n, openGmailAttachment } from "@/lib/n8n";

const fetchMock = vi.fn();
const att = (mimeType: string) => ({ gmail_id: "g1", attachmentId: "a1", mimeType, name: "file" });

beforeEach(() => {
  vi.restoreAllMocks();
  fetchMock.mockReset();
  h.error.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  h.session.mockResolvedValue({ data: { session: { access_token: "user-token" } } });
  fetchMock.mockImplementation(async () => new Response("data", { status: 200 }));
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
});

describe("callN8n", () => {
  it("goes through the protected function with the signed-in user's token", async () => {
    await callN8n("email-actions", { action: "delete" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/functions/v1/n8n-proxy?link=email-actions");
    expect(url).not.toContain("n8n.cloud");
    expect(init.headers.Authorization).toBe("Bearer user-token");
    expect(JSON.parse(init.body)).toEqual({ action: "delete" });
  });
  it("sends nothing when signed out", async () => {
    h.session.mockResolvedValue({ data: { session: null } });
    await expect(callN8n("email-actions", {})).rejects.toThrow("Not signed in");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("openGmailAttachment", () => {
  it("opens a PDF in a tab", async () => {
    const tab: any = { location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(tab);
    await openGmailAttachment(att("application/pdf"));
    expect(tab.location.href).toBe("blob:x");
  });
  it("downloads a web page instead of opening it", async () => {
    const open = vi.spyOn(window, "open");
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await openGmailAttachment(att("text/html"));
    expect(open).not.toHaveBeenCalled();
    expect(click).toHaveBeenCalledTimes(1);
    expect((URL.createObjectURL as any).mock.calls[0][0].type).toBe("application/octet-stream");
  });
  it("closes the tab and says so when it fails", async () => {
    const tab: any = { location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(tab);
    fetchMock.mockImplementation(async () => new Response("no", { status: 502 }));
    await openGmailAttachment(att("application/pdf"));
    expect(tab.close).toHaveBeenCalled();
    expect(h.error).toHaveBeenCalled();
  });
});
