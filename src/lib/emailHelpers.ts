import type { Email } from "@/lib/emailData";
import { format } from "date-fns";
import { getThreadReminder, isReminderDormant } from "@/lib/reminders";
import { isInboundMessage } from "@/lib/threadHelpers";

type WaitingInput = Pick<Email, "status" | "thread_id" | "created_at"> & {
  direction?: string | null;
};

/**
 * Returns the set of thread_ids that are genuinely "waiting on them."
 *
 * A thread is waiting ONLY if its LATEST email is an outbound reply or has
 * status 'waiting'. If the newest email in the thread is an inbound message
 * that still needs a response, the thread is NOT waiting — the ball is back
 * in our court and it belongs in "Needs My Reply."
 *
 * This fixes the bug where a stale older 'waiting' row hid a newer inbound
 * reply on the same thread.
 */
export function computeWaitingThreadIds(allEmails: WaitingInput[]): Set<string> {
  const getTime = (e: WaitingInput) => new Date(e.created_at || 0).getTime();

  // Find the latest email per thread.
  const latestByThread = new Map<string, WaitingInput>();
  for (const e of allEmails) {
    if (!e.thread_id) continue;
    const existing = latestByThread.get(e.thread_id);
    if (!existing || getTime(e) > getTime(existing)) {
      latestByThread.set(e.thread_id, e);
    }
  }

  // A thread is "waiting" only if its latest email is outbound or status=waiting.
  const result = new Set<string>();
  latestByThread.forEach((latest, threadId) => {
    if (latest.status === "waiting" || (latest as any).direction === "outbound") {
      result.add(threadId);
    }
  });
  return result;
}

/**
 * Count distinct threads in the "Needs My Reply" bucket.
 * - Includes emails where status is 'pending' or 'needs_response'
 * - Inbound (or null direction) only
 * - Excludes any thread whose LATEST email is waiting/outbound
 * - Emails with null thread_id each count as their own bucket
 *
 * This MUST stay in sync with the needsReplyEmails memo in src/pages/Inbox.tsx.
 */
export function countNeedsReplyThreads(
  allEmails: (Pick<Email, "status" | "thread_id" | "created_at"> & { direction?: string | null; remind_on?: string | null })[],
  todayStr = format(new Date(), "yyyy-MM-dd"),
): number {
  const waitingThreadIds = computeWaitingThreadIds(allEmails);
  const rowsByThread = new Map<string, typeof allEmails>();
  for (const row of allEmails) {
    if (!row.thread_id) continue;
    const rows = rowsByThread.get(row.thread_id) || [];
    rows.push(row);
    rowsByThread.set(row.thread_id, rows);
  }
  const matches = allEmails.filter(e =>
    (e.status === "pending" || e.status === "needs_response") &&
    ((e as any).direction === "inbound" || !(e as any).direction) &&
    (!e.thread_id || !waitingThreadIds.has(e.thread_id)) &&
    !isReminderDormant(getThreadReminder(e.thread_id ? rowsByThread.get(e.thread_id) || [e] : [e]), todayStr)
  );

  const seenThreads = new Set<string>();
  let count = 0;
  for (const e of matches) {
    if (!e.thread_id) {
      count += 1;
    } else if (!seenThreads.has(e.thread_id)) {
      seenThreads.add(e.thread_id);
      count += 1;
    }
  }
  return count + getDueFollowUps(allEmails, todayStr).length;
}

const CLOSED_STATUSES = new Set(["deleted", "archived", "spam", "resolved"]);

type FollowUpInput = {
  id?: string;
  status: string | null;
  thread_id: string | null;
  created_at: string | null;
  direction?: string | null;
  from_email?: string | null;
  remind_on?: string | null;
};

/**
 * Threads that return to "Needs My Reply" as follow-ups: the thread's reminder
 * date is today or earlier AND its latest NON-closed message (closed =
 * deleted/archived/spam/resolved, the same rule the Waiting list uses) is one
 * Abu sent (outbound) or a row moved to Waiting.
 *
 * Not included: no reminder, a future reminder, a customer reply newer than the
 * reminder (the reminder is read from the newest row), a thread with no open
 * message left, or a thread that already shows as a normal Needs My Reply row.
 *
 * Used by the Needs My Reply list, the flag logic AND countNeedsReplyThreads so
 * they cannot drift apart. Most overdue first.
 */
export function getDueFollowUps<T extends FollowUpInput>(
  rows: T[],
  todayStr = format(new Date(), "yyyy-MM-dd"),
): { key: string; newest: T; inbound: T | null; remindOn: string }[] {
  const waitingThreadIds = computeWaitingThreadIds(rows);
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = row.thread_id || row.id;
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  const time = (r: T) => new Date(r.created_at || 0).getTime();
  const result: { key: string; newest: T; inbound: T | null; remindOn: string }[] = [];
  groups.forEach((group, key) => {
    const remindOn = getThreadReminder(group);
    if (!remindOn || isReminderDormant(remindOn, todayStr)) return;

    let latestOpen: T | null = null;
    let inbound: T | null = null;
    for (const row of group) {
      if (!CLOSED_STATUSES.has(row.status || "") && (!latestOpen || time(row) > time(latestOpen))) latestOpen = row;
      if (isInboundMessage(row) && (!inbound || time(row) > time(inbound))) inbound = row;
    }
    if (!latestOpen) return;
    if (!(latestOpen.direction === "outbound" || latestOpen.status === "waiting")) return;

    const alreadyNormalRow =
      (!!group[0].thread_id && !waitingThreadIds.has(key)) &&
      group.some(
        (r) =>
          (r.status === "pending" || r.status === "needs_response") &&
          (r.direction === "inbound" || !r.direction),
      );
    if (alreadyNormalRow) return;

    result.push({ key, newest: latestOpen, inbound, remindOn });
  });
  return result.sort((a, b) => a.remindOn.localeCompare(b.remindOn) || time(b.newest) - time(a.newest));
}

/**
 * The row shown in Needs My Reply for a due follow-up. Same row id and status as
 * the Waiting list uses (so Archive and Delete behave the same). draft_response
 * is always emptied so Reply opens blank, never with an old sent message or a
 * parked draft. When the row is one Abu sent and the thread has a customer
 * message, the customer's name, subject, bucket and recipients are shown.
 */
export function toFollowUpRow<T extends Partial<Email> & { direction?: string | null }>(newest: T, inbound: T | null): T {
  if (newest.direction !== "outbound" || !inbound) return { ...newest, draft_response: null };
  return {
    ...newest,
    from_name: inbound.from_name,
    from_email: inbound.from_email,
    subject: inbound.subject,
    bucket: inbound.bucket,
    to_recipients: inbound.to_recipients,
    cc_recipients: inbound.cc_recipients,
    to_email_all: inbound.to_email_all,
    cc_emails: inbound.cc_emails,
    draft_response: null,
  };
}

/**
 * The Needs My Reply list. The first part is the ORIGINAL logic from
 * Inbox.tsx, moved here unchanged. Due follow-ups are added at the end.
 */
export function buildNeedsReplyEmails(
  allEmails: Email[],
  todayStr = format(new Date(), "yyyy-MM-dd"),
): Email[] {
  const waitingThreadIds = computeWaitingThreadIds(allEmails);
  const threadEmailsMap = new Map<string, Email[]>();
  allEmails.forEach((e) => {
    if (!e.thread_id) return;
    const arr = threadEmailsMap.get(e.thread_id);
    if (arr) arr.push(e);
    else threadEmailsMap.set(e.thread_id, [e]);
  });

  const getTime = (e: Email) => new Date(e.created_at || 0).getTime();
  const matches = allEmails.filter(
    (e) =>
      (e.status === "pending" || e.status === "needs_response") &&
      ((e as any).direction === "inbound" || !(e as any).direction) &&
      (!e.thread_id || !waitingThreadIds.has(e.thread_id)) &&
      !isReminderDormant(getThreadReminder(e.thread_id ? threadEmailsMap.get(e.thread_id) || [e] : [e]), todayStr),
  );

  const latestByThread = new Map<string, Email>();
  const result: Email[] = [];
  matches
    .slice()
    .sort((a, b) => getTime(b) - getTime(a))
    .forEach((e) => {
      if (!e.thread_id) {
        result.push(e);
      } else if (!latestByThread.has(e.thread_id)) {
        latestByThread.set(e.thread_id, e);
      }
    });
  latestByThread.forEach((e) => result.push(e));

  /* Due follow-ups go FIRST (most overdue first) so they are never buried. */
  const followUps = getDueFollowUps(allEmails, todayStr).map((f) => toFollowUpRow(f.newest, f.inbound));
  return [...followUps, ...result.sort((a, b) => getTime(b) - getTime(a))];
}
