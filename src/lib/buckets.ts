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