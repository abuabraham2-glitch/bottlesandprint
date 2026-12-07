import { isInboundMessage } from "@/lib/threadHelpers";

export const BUCKETS = [
  { key: "QUOTE_NEEDED", label: "Quotes needed", dot: "#E8743B" },
  { key: "ARTWORK", label: "Client artwork received", dot: "#6D28D9" },
  { key: "ORDER", label: "Order related", dot: "#15803D" },
  { key: "BILLS", label: "Bills & invoices", dot: "#78350F" },
  { key: "GENERAL", label: "General inquiries", dot: "#5c5a52" },
  { key: "FYI", label: "FYI only", dot: null },
] as const;
export type BucketKey = (typeof BUCKETS)[number]["key"];
export function normalizeBucket(b: string | null | undefined): BucketKey {
  return BUCKETS.some((x) => x.key === b) ? (b as BucketKey) : "GENERAL";
}
type NewCountEmail = { bucket?: string | null; is_read?: boolean | null; direction?: string | null; from_email?: string | null };
export function countNewByBucket<T extends NewCountEmail>(
  threads: T[],
  siblingsOf: (email: T) => NewCountEmail[],
): Record<BucketKey, number> {
  const counts: Record<BucketKey, number> = { QUOTE_NEEDED: 0, ARTWORK: 0, ORDER: 0, BILLS: 0, GENERAL: 0, FYI: 0 };
  for (const email of threads) {
    if (siblingsOf(email).some((r) => r.is_read === false && isInboundMessage(r))) counts[normalizeBucket(email.bucket)] += 1;
  }
  return counts;
}
