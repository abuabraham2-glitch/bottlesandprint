import type { BucketKey } from "@/lib/buckets";

/* Rules approved by Abu (Dec 8). Pure functions, no AI, no network. */

/** Order for "What should I start with?" (not the same as the left-rail order). */
export const ASK_BUCKET_ORDER: BucketKey[] = ["QUOTE_NEEDED", "ORDER", "ARTWORK", "GENERAL", "BILLS", "FYI"];

export type AskThread = {
  id: string;
  bucket: BucketKey;
  name: string;
  subject: string;
  /** Business hours the customer has been waiting (0 for a returned follow-up). */
  waitHours: number;
  /** Solid red flag: flagged by Abu, auto-solid, or a returned follow-up. */
  red: boolean;
  /** A returned "Follow up today" thread. */
  followUp: boolean;
  /** Time (ms) of the newest customer message in the thread, or null. */
  lastInboundMs: number | null;
};

const bucketRank = (b: BucketKey) => ASK_BUCKET_ORDER.indexOf(b);

/** "This morning" = 8:00 AM today. Before 8:00 AM it counts from midnight. */
export function askCutoff(now: Date): Date {
  const hour = now.getHours() >= 8 ? 8 : 0;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, 0, 0, 0);
}

/** Button wording: "until tomorrow" Monday to Thursday, "until Monday" Friday to Sunday. */
export function waitUntilLabel(now: Date): "tomorrow" | "Monday" {
  const day = now.getDay();
  return day === 5 || day === 6 || day === 0 ? "Monday" : "tomorrow";
}

/** What's left today: everything in Needs My Reply, by bucket, plus follow-ups to approve. */
export function leftToday(threads: AskThread[], followUpsToApprove: number) {
  const byBucket = ASK_BUCKET_ORDER.map((bucket) => ({
    bucket,
    count: threads.filter((t) => t.bucket === bucket).length,
  })).filter((b) => b.count > 0);
  return {
    total: threads.length,
    followUpsToday: threads.filter((t) => t.followUp).length,
    followUpsToApprove,
    byBucket,
  };
}

/** New since this morning: still in Needs My Reply with a customer message after the cutoff. Returned follow-ups never count. */
export function newSinceMorning(threads: AskThread[], now: Date): AskThread[] {
  const cutoff = askCutoff(now).getTime();
  return threads
    .filter((t) => !t.followUp && t.lastInboundMs !== null && t.lastInboundMs > cutoff)
    .sort((a, b) => (b.lastInboundMs || 0) - (a.lastInboundMs || 0) || a.id.localeCompare(b.id));
}

/**
 * Start with: bucket order; inside a bucket red-flagged first (returned follow-ups
 * before other reds), then longest waiting. FYI is only suggested when nothing else is left.
 */
export function startWith(threads: AskThread[]): { first: AskThread | null; then: AskThread[] } {
  const nonFyi = threads.filter((t) => t.bucket !== "FYI");
  const pool = nonFyi.length > 0 ? nonFyi : threads;
  const sorted = pool.slice().sort(
    (a, b) =>
      bucketRank(a.bucket) - bucketRank(b.bucket) ||
      Number(b.red) - Number(a.red) ||
      Number(b.followUp) - Number(a.followUp) ||
      b.waitHours - a.waitHours ||
      a.id.localeCompare(b.id),
  );
  return { first: sorted[0] || null, then: sorted.slice(1, 3) };
}

/** Can wait: not red, not Order related, and waited under 24 business hours. FYI always can wait, however old. */
export function canWait(threads: AskThread[]): AskThread[] {
  return threads
    .filter((t) => !t.red && !t.followUp && t.bucket !== "ORDER" && (t.bucket === "FYI" || t.waitHours < 24))
    .sort((a, b) => bucketRank(a.bucket) - bucketRank(b.bucket) || b.waitHours - a.waitHours || a.id.localeCompare(b.id));
}
