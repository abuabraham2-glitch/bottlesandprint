import { describe, expect, it } from "vitest";
import { messageGist, splitThread } from "@/lib/threadGist";

const inbound = (id: string, is_read: boolean) => ({ id, direction: "inbound", is_read });
const outbound = (id: string, is_read: boolean) => ({ id, direction: "outbound", is_read });

describe("splitThread", () => {
  it("shows only the last message in full when three messages are read", () => {
    const messages = [inbound("1", true), outbound("2", true), inbound("3", true)];
    const result = splitThread(messages);
    expect(result.full).toEqual([messages[2]]);
    expect(result.earlier).toEqual(messages.slice(0, 2));
    expect(result.unreadCount).toBe(0);
  });

  it("puts all unread inbound messages in full and every other message in earlier", () => {
    const messages = [inbound("1", true), outbound("2", true), inbound("3", false), inbound("4", false)];
    const result = splitThread(messages);
    expect(result.full).toEqual(messages.slice(2));
    expect(result.earlier).toEqual(messages.slice(0, 2));
    expect(result.unreadCount).toBe(2);
  });

  it("never treats an outbound message as unread", () => {
    const messages = [inbound("1", true), outbound("2", false)];
    const result = splitThread(messages);
    expect(result.full).toEqual([messages[1]]);
    expect(result.earlier).toEqual([messages[0]]);
    expect(result.unreadCount).toBe(0);
  });

  it("returns empty results for an empty list", () => {
    expect(splitThread([])).toEqual({ full: [], earlier: [], unreadCount: 0 });
  });
});

describe("messageGist", () => {
  it("returns Sent the quote for an outbound zero-tooling quote", () => {
    expect(messageGist({ direction: "outbound", body: "Quote details: Tooling = $0 (zero)" })).toBe("Sent the quote");
  });

  it("returns the first sentence of an outbound message", () => {
    expect(messageGist({ direction: "outbound", body: "Hi Terry, thanks for the artwork. Lead time is 3 weeks." })).toBe("Hi Terry, thanks for the artwork.");
  });

  it("cuts an outbound first sentence to at most 70 characters with an ellipsis", () => {
    const result = messageGist({
      direction: "outbound",
      body: "This is a very long first sentence that keeps going with enough words to exceed the seventy character limit. Next sentence.",
    });
    expect(result.length).toBeLessThanOrEqual(70);
    expect(result.endsWith("…")).toBe(true);
  });

  it("returns a trimmed inbound incoming summary", () => {
    expect(messageGist({ direction: "inbound", incoming_summary: "  Customer approved the artwork.  ", body: "Ignored" })).toBe("Customer approved the artwork.");
  });

  it("falls back to a snippet of an inbound body without a summary", () => {
    expect(messageGist({ direction: "inbound", incoming_summary: " ", body: "<p>Please send the revised invoice.</p>" })).toBe("Please send the revised invoice.");
  });
});
