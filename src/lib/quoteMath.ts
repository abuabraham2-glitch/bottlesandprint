/**
 * Quote math for the in-app calculator.
 *
 * Client prices and quote wording come from the shared pricing engine
 * (supabase/functions/_shared/pricingEngine.ts). Change client prices THERE.
 * This file only adds the internal vendor costs and margins.
 *
 * VENDOR_RATES were confirmed with the vendor on 2026-07-28.
 * Vendor numbers are internal only and must never appear in client-facing text.
 */
import {
  priceQuote,
  quoteText,
  type PriceResult,
  type PricingTier as EngineTier,
} from "../../supabase/functions/_shared/pricingEngine";

export { money } from "../../supabase/functions/_shared/pricingEngine";

export const VENDOR_RATES = {
  perUnitFrom2k: 0.135,
  setupFrom2k: 175,
  /** per screen change; under 2,000 units it applies to SKU changes only */
  screenChange: 42,
  /** index 0 = 1 color, 1 = 2 colors, 2 = 3 colors. Applies 111–1,999 units. */
  minPrintUnder2k: [500, 600, 700],
  /** null = no vendor rate on file yet */
  flatUpTo110: [225, 275, null] as (number | null)[],
  newFilmPerScreen: 43,
  newScreenPerScreen: 82,
};

export type PricingTier = "empty" | EngineTier;

export interface QuoteInput {
  qty: number;
  /** Total print passes, front and back added together. */
  colors: number;
  skus: number;
  /** How many screens are the same on every SKU. */
  sharedScreens: number;
}

export interface QuoteResult extends Omit<PriceResult, "tier"> {
  tier: PricingTier;
  tierLabel: string;
  isPriceOverridden: boolean;
  vendorPrintCost: number | null;
  vendorFilmCost: number;
  vendorScreenCost: number;
  vendorRepeatCost: number | null;
  vendorFirstCost: number | null;
  repeatProfit: number | null;
  repeatMargin: number | null;
  firstProfit: number | null;
  firstMargin: number | null;
  vendorNote: string | null;
}

const atLeast = (n: number, min: number) => Math.max(min, Math.floor(n) || min);

function tierLabelFor(tier: PricingTier, qty: number, colors: number): string {
  if (tier === "empty") return "Enter a quantity";
  if (tier === "flat") return "Flat minimum, 110 units or less";
  if (tier === "balance") return "Balance rate, 111 to 1,999 units";
  if (tier === "volume") return "Volume rate, 2,000 units and up";
  return colors > 3 ? `${colors} colors: price by hand` : "Over 30,000 units: price by hand";
}

/** What the vendor charges to print, or null when there is no rate on file. */
function vendorPrintCostFor(qty: number, colors: number, totalScreens: number): number | null {
  if (colors > 3) return null;
  // The vendor charges a screen change for every screen after the first, color or SKU (Abu, 2026-12-21).
  // Under 2,000 units the minimum already covers the color changes, so only the SKU changes are added.
  if (qty < 2000) {
    const minimum = (qty <= 110 ? VENDOR_RATES.flatUpTo110 : VENDOR_RATES.minPrintUnder2k)[colors - 1];
    return minimum === null ? null : minimum + VENDOR_RATES.screenChange * (totalScreens - colors);
  }
  return (
    qty * VENDOR_RATES.perUnitFrom2k +
    VENDOR_RATES.setupFrom2k +
    VENDOR_RATES.screenChange * (totalScreens - 1)
  );
}

export function calculateQuote(input: QuoteInput, priceOverride?: number | null): QuoteResult {
  const qty = atLeast(input.qty, 0);
  const colors = atLeast(input.colors, 1);
  const empty = qty < 1;

  const priced = priceQuote(
    { qty: empty ? 1 : qty, colors, skus: input.skus, sharedScreens: input.sharedScreens },
    priceOverride,
  );
  const tier: PricingTier = empty ? "empty" : priced.tier;
  const firstOrderTotal = empty ? null : priced.firstOrderTotal;
  const repeatOrderTotal = empty ? null : priced.repeatOrderTotal;

  const vendorPrintCost = empty ? null : vendorPrintCostFor(qty, colors, priced.totalScreens);
  const vendorNote =
    !empty && vendorPrintCost === null
      ? `No vendor rate on file for ${colors} colors${colors > 3 ? "" : " at 110 units or less"}.`
      : null;
  const vendorFilmCost = priced.totalScreens * VENDOR_RATES.newFilmPerScreen;
  const vendorScreenCost = priced.totalScreens * VENDOR_RATES.newScreenPerScreen;
  const vendorFirstCost = vendorPrintCost === null ? null : vendorPrintCost + vendorFilmCost + vendorScreenCost;

  const profit = (total: number | null, cost: number | null) => (total === null || cost === null ? null : total - cost);
  const margin = (p: number | null, total: number | null) => (p !== null && total ? p / total : null);
  const repeatProfit = profit(repeatOrderTotal, vendorPrintCost);
  const firstProfit = profit(firstOrderTotal, vendorFirstCost);

  return {
    ...priced,
    qty,
    tier,
    tierLabel: tierLabelFor(tier, qty, colors),
    flatCharge: empty ? null : priced.flatCharge,
    firstOrderTotal,
    repeatOrderTotal,
    isPriceOverridden:
      priced.pricePerUnit !== null &&
      priced.bookPricePerUnit !== null &&
      Math.abs(priced.pricePerUnit - priced.bookPricePerUnit) > 1e-9,
    vendorPrintCost,
    vendorFilmCost,
    vendorScreenCost,
    vendorRepeatCost: vendorPrintCost,
    vendorFirstCost,
    repeatProfit,
    repeatMargin: margin(repeatProfit, repeatOrderTotal),
    firstProfit,
    firstMargin: margin(firstProfit, firstOrderTotal),
    vendorNote,
  };
}

/** Client-facing quote text. MUST NOT contain any vendor cost or margin figure. */
export function formatQuoteText(r: QuoteResult): string {
  return r.tier === "empty" ? "Enter a quantity to see the quote." : quoteText({ ...r, tier: r.tier });
}
