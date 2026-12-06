import { extractSnippet, isInboundMessage } from "@/lib/threadHelpers";

type ThreadGistMessage = {
  id?: string;
  direction?: string | null;
  from_email?: string | null;
  from_name?: string | null;
  body?: string | null;
  draft_response?: string | null;
  incoming_summary?: string | null;
  is_read?: boolean | null;
};

export function messageGist(msg: ThreadGistMessage): string {
  if (isInboundMessage(msg)) {
    const summary = msg.incoming_summary?.trim();
    if (summary) return summary;
    return extractSnippet(msg.body, 70) || "(no text)";
  }

  const text = msg.draft_response || msg.body || "";
  if (text.includes("Tooling = $0 (zero)")) return "Sent the quote";

  const snippet = extractSnippet(text, 400);
  const firstSentence = snippet.match(/^.*?[.!?](?=\s|$)/)?.[0] || snippet;
  if (!firstSentence) return "(no text)";
  if (firstSentence.length > 70) return `${firstSentence.slice(0, 69)}…`;
  return firstSentence;
}

export function splitThread<T extends ThreadGistMessage>(messages: T[]): {
  full: T[];
  earlier: T[];
  unreadCount: number;
} {
  if (messages.length === 0) return { full: [], earlier: [], unreadCount: 0 };

  const unread = messages.filter((message) => isInboundMessage(message) && message.is_read === false);
  if (unread.length > 0) {
    const unreadSet = new Set(unread);
    return {
      full: unread,
      earlier: messages.filter((message) => !unreadSet.has(message)),
      unreadCount: unread.length,
    };
  }

  return {
    full: [messages[messages.length - 1]],
    earlier: messages.slice(0, -1),
    unreadCount: 0,
  };
}
