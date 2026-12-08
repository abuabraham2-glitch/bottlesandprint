import type { BucketKey } from "@/lib/buckets";
import { isInboundMessage } from "@/lib/threadHelpers";

export const FOLLOW_UP_LABEL = "Follow up today";

export function weekdayHoursBetween(startMs: number, endMs: number): number {
  if (endMs <= startMs) return 0;
  let hours = 0;
  let cursor = startMs;
  while (cursor < endMs) {
    const day = new Date(cursor);
    const nextDay = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
    const segmentEnd = Math.min(nextDay, endMs);
    if (day.getDay() !== 0 && day.getDay() !== 6) {
      hours += (segmentEnd - cursor) / 3600000;
    }
    cursor = segmentEnd;
  }
  return hours;
}

export function formatWait(hours: number): string {
  if (hours < 1) return "<1h";
  const wholeHours = Math.floor(hours);
  if (wholeHours < 24) return `${wholeHours}h`;
  const days = Math.floor(wholeHours / 24);
  const remainder = wholeHours % 24;
  return remainder ? `${days}d ${remainder}h` : `${days}d`;
}

type ClockEmail = {
  direction?: string | null;
  from_email?: string | null;
  status: string;
  approved_sent_at?: string | null;
  original_sent_at?: string | null;
  created_at: string;
};

export function threadClockStart(siblings: readonly ClockEmail[], fallbackMs: number): number {
  let lastOutbound = 0;
  for (const sibling of siblings) {
    if (sibling.direction !== "outbound") continue;
    const time = new Date(sibling.approved_sent_at || sibling.original_sent_at || sibling.created_at).getTime();
    if (time > lastOutbound) lastOutbound = time;
  }
  let earliest = Infinity;
  for (const sibling of siblings) {
    if (!isInboundMessage(sibling) || (sibling.status !== "pending" && sibling.status !== "needs_response")) continue;
    const time = new Date(sibling.original_sent_at || sibling.created_at).getTime();
    if (time > lastOutbound && time < earliest) earliest = time;
  }
  return earliest === Infinity ? fallbackMs : earliest;
}

export function autoFlag(bucket: BucketKey, waitHours: number): "none" | "hollow" | "solid" {
  if (bucket === "QUOTE_NEEDED") return "solid";
  if (bucket === "GENERAL") return waitHours >= 24 ? "solid" : "hollow";
  return "none";
}