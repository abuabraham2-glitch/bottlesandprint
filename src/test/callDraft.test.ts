import { describe, it, expect } from "vitest";
import { buildCallDraftPayload, canDraftFromCall, getCallEmail } from "@/lib/callDraft";

const call = (over: any = {}) =>
  ({ id: "c1", email: "", summary: "", category: "INBOUND", quote_details: null, action_items: null, ...over }) as any;

describe("call drafts", () => {
  it("shows the buttons on an INBOUND call that has an email", () => {
    expect(canDraftFromCall(call({ email: "john@example.com" }))).toBe(true);
  });
  it("hides them on an INBOUND call with no email, keeps them on sales calls", () => {
    expect(canDraftFromCall(call({ summary: "Silent caller." }))).toBe(false);
    expect(canDraftFromCall(call({ category: "SALES_NEW" }))).toBe(true);
    expect(canDraftFromCall(call({ category: null }))).toBe(false);
  });
  it("finds an email in the summary, without the trailing period", () => {
    expect(getCallEmail(call({ summary: "Reach her at jane.doe@acme.co.uk." }))).toBe("jane.doe@acme.co.uk");
  });
  it("prefers the saved email and never picks our own address", () => {
    expect(getCallEmail(call({ email: " a@b.com ", summary: "x@y.com" }))).toBe("a@b.com");
    expect(getCallEmail(call({ summary: "Sent to abu@bottlesandprint.com" }))).toBe("");
  });
  it("tells the workflow which kind of draft to write", () => {
    expect(buildCallDraftPayload(call(), false).has_quote_request).toBe(false);
    expect(buildCallDraftPayload(call(), true).has_quote_request).toBe(true);
  });
  it("sends quote details as readable text, not [object Object]", () => {
    expect(buildCallDraftPayload(call({ quote_details: { quantity: 1000 } }), true).quote_details).toBe('{"quantity":1000}');
  });
});
