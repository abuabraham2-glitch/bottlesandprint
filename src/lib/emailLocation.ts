import { BUCKETS, normalizeBucket, type BucketKey } from "@/lib/buckets";

/* Where an email lives in the app. Used by Search (location line) and by
   "Open in Inbox" (jump to the right tab/bucket and open the thread). */

export type LocationRow = {
  id?: string;
  thread_id?: string | null;
  status?: string | null;
  tier?: string | null;
  category?: string | null;
  direction?: string | null;
  bucket?: string | null;
};

/* Same test the Spam tab uses (useSpamEmails). */
export function isSpamRow(row: LocationRow): boolean {
  return row.status === "spam" || row.category === "SPAM" || row.tier === "SPAM";
}

/* Label for ONE message, from its own fields. Null when nothing fits. */
export function rowLocationLabel(row: LocationRow): string | null {
  if (row.status === "deleted") return "Trash";
  if (isSpamRow(row)) return "Spam";
  if (row.status === "archived" || row.status === "resolved") return "Archive";
  if (row.status === "needs_response" || row.status === "pending") {
    const key = normalizeBucket(row.bucket);
    const label = BUCKETS.find((b) => b.key === key)?.label ?? "General inquiries";
    return `Needs My Reply, ${label}`;
  }
  if (row.status === "waiting") return "Waiting on Them";
  if (row.status === "approved_sent" || row.direction === "outbound") return "Sent";
  return null;
}

export type ThreadLocation<T extends LocationRow> =
  | { kind: "trash" }
  | { kind: "spam" }
  | { kind: "needs_reply"; bucket: BucketKey; open: T }
  | { kind: "reminders"; open: T }
  | { kind: "archive" };

/* Where the THREAD of this row lives, using the Inbox's own lists.
   needsReply: the Needs My Reply list (one entry per thread).
   reminderRows: the entries shown under Reminders (dated + No date yet). */
export function locateThread<T extends LocationRow>(
  row: T,
  needsReply: T[],
  reminderRows: T[],
): ThreadLocation<T> {
  if (row.status === "deleted") return { kind: "trash" };
  if (isSpamRow(row)) return { kind: "spam" };
  const key = row.thread_id || row.id;
  const inNeeds = needsReply.find((e) => (e.thread_id || e.id) === key);
  if (inNeeds) return { kind: "needs_reply", bucket: normalizeBucket(inNeeds.bucket), open: inNeeds };
  const inReminders = reminderRows.find((e) => (e.thread_id || e.id) === key);
  if (inReminders) return { kind: "reminders", open: inReminders };
  return { kind: "archive" };
}
