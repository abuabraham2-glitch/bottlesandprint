import { isAbuEmail } from "@/lib/threadHelpers";

export const FOLLOW_UP_WINDOW_DAYS = 30;

export const FOLLOW_UP_TEMPLATES: Record<1 | 2, string> = {
  1: "Hi there,\n\nJust wanted to follow up. Did you get a chance to review the quote I sent over?\nDo you have any questions, feedback, or updates for me?\n\nBest,\nAbu\nBottles & Print\n(951) 725-1786",
  2: "I haven't heard back from you. Are you still interested in printing at this time? Let me know if you have any questions or concerns.\n\nBest,\nAbu\nBottles & Print\n(951) 725-1786",
};

export function followUpTextToHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
}

export function followUpSubject(subject: string | null): string {
  if (!subject?.trim()) return "Re: Your Quote";
  if (/^re:/i.test(subject.trim())) return subject;
  return `Re: ${subject}`;
}

export type QuotedEmail = {
  id: string;
  from_email: string | null;
  from_name: string | null;
  subject: string | null;
  gmail_id: string | null;
  thread_id: string | null;
  quoted_at: string | null;
};

export type InboundEmail = {
  from_email: string | null;
  created_at: string;
  gmail_id: string | null;
  status: string | null;
};

export type FollowUpRecord = {
  email_id: string | null;
  follow_up_number: number | null;
  sent_at: string | null;
  cancelled: boolean | null;
};

export type DueFollowUp = {
  email: QuotedEmail;
  touch: 1 | 2;
  daysSince: number;
  text: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function getDueFollowUps(
  quoted: QuotedEmail[],
  inbound: InboundEmail[],
  records: FollowUpRecord[],
  nowMs: number,
): DueFollowUp[] {
  const due: DueFollowUp[] = [];

  for (const email of quoted) {
    if (!email.id || !email.from_email || !email.quoted_at) continue;

    const quotedMs = new Date(email.quoted_at).getTime();
    if (!Number.isFinite(quotedMs)) continue;
    if (nowMs - quotedMs > FOLLOW_UP_WINDOW_DAYS * DAY_MS) continue;
    if (!email.gmail_id || email.gmail_id.startsWith("manual-")) continue;

    const quoteFrom = email.from_email.trim().toLowerCase();
    const hasReply = inbound.some((reply) => {
      if (reply.from_email?.trim().toLowerCase() !== quoteFrom) return false;
      if (isAbuEmail(reply.from_email)) return false;
      if (reply.gmail_id?.startsWith("manual-")) return false;
      if (reply.status === "spam") return false;
      return new Date(reply.created_at).getTime() > quotedMs;
    });
    if (hasReply) continue;

    const daysSince = Math.floor((nowMs - quotedMs) / DAY_MS);
    const handled = (touch: 1 | 2) =>
      records.some(
        (record) =>
          record.email_id === email.id &&
          record.follow_up_number === touch &&
          (record.sent_at !== null || record.cancelled === true),
      );

    let touch: 1 | 2;
    if (handled(2)) continue;
    if (daysSince >= 21) {
      touch = 2;
    } else if (daysSince >= 7 && !handled(1)) {
      touch = 1;
    } else {
      continue;
    }

    due.push({ email, touch, daysSince, text: FOLLOW_UP_TEMPLATES[touch] });
  }

  return due.sort(
    (a, b) => new Date(a.email.quoted_at!).getTime() - new Date(b.email.quoted_at!).getTime(),
  );
}
