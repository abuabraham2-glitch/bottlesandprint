/**
 * Single source of truth for Bottles & Print quote math inside the app.
 *
 * CLIENT_RATES mirror unified-math-engine.md (Unified Math Engine v2).
 * If any CLIENT rate changes here it MUST also be changed in three n8n nodes:
 * Quote Builder, Email Processor v4, and Maya Call Summary.
 *
 * VENDOR_RATES were confirmed with the vendor on 2026-07-28.
 * Vendor numbers are internal only and must never appear in client-facing text.
 */

export const CLIENT_RATES = {
  filmPerScreen: 75,
  screenPerScreen: 150,
  setupFirstColor: 250,
  setupAdditionalColor: 100,
  /** index 0 = 1 color, 1 = 2 colors, 2 = 3 colors */
  flatChargeUpTo110: [325, 375, 425],
  /** total print balance for 111–1,999 units */
  balanceUnder2k: [
    { upToQty: 500, byColor: [500, 640, 860] },
    { upToQty: 1000, byColor: [520, 660, 920] },
    { upToQty: 1999, byColor: [560, 740, 1040] },
  ],
  /** [maxQty, pricePerUnit], ascending. Past the last entry = custom quote. */
  tiersByColor: {
    1: [
      [2500, 0.26],
      [3000, 0.25],
      [3500, 0.24],
      [4000, 0.23],
      [5500, 0.22],
      [8000, 0.21],
      [10000, 0.2],
      [11000, 0.19],
      [12000, 0.188],
      [13000, 0.187],
      [14000, 0.186],
      [15500, 0.185],
      [17500, 0.184],
      [19500, 0.183],
      [22500, 0.182],
      [26500, 0.181],
      [30000, 0.18],
    ],
    2: [
      [2500, 0.44],
      [3000, 0.43],
      [3500, 0.42],
      [4000, 0.41],
      [5500, 0.4],
      [8000, 0.372],
      [10000, 0.37],
      [11000, 0.363],
      [12000, 0.361],
      [30000, 0.36],
    ],
    3: [
      [2500, 0.66],
      [3000, 0.65],
      [3500, 0.63],
      [4000, 0.62],
      [5500, 0.6],
      [8000, 0.56],
      [10000, 0.56],
      [30000, 0.54],
    ],
  } as Record<number, number[][]>,
};

export const VENDOR_RATES = {
  perUnitFrom2k: 0.135,
  setupFrom2k: 175,
  screenChangeFrom2k: 42,
  /** index 0 = 1 color, 1 = 2 colors, 2 = 3 colors. Applies 111–1,999 units. */
  minPrintUnder2k: [500, 600, 700],
  /** null = no vendor rate on file yet */
  flatUpTo110: [225, 275, null] as (number | null)[],
  newFilmPerScreen: 43,
  newScreenPerScreen: 82,
};

/**
 * Decimal places used when printing the per-unit price in client-facing text.
 * Eleven rate tiers carry three decimals (e.g. 0.185, 0.372). Printing two
 * decimals made the line items disagree with the stated total by up to $77.50.
 * All four live n8n Math Engine copies use 3 with one trailing zero trimmed,
 * so $0.26 still prints as "$0.26" and $0.185 prints as "$0.185".
 * Keep this at 3 and keep the .replace(/0$/, "") below, or the app's copied
 * text will stop matching the automated quote emails.
 */
export const PRINT_PRICE_DECIMALS = 3;

export type PricingTier = "empty" | "flat" | "balance" | "volume" | "custom";

export interface QuoteInput {
  qty: number;
  colors: number;
  skus: number;
  sharedFirstColor: boolean;
}

export interface SetupLine {
  label: string;
  amount: number;
}

export interface QuoteResult {
  qty: number;
  colors: number;
  skus: number;
  sharedFirstColor: boolean;
  totalScreens: number;
  filmTotal: number;
  screenTotal: number;
  setupLines: SetupLine[];
  setupTotal: number;
  tier: PricingTier;
  tierLabel: string;
  bookPricePerUnit: number | null;
  pricePerUnit: number | null;
  isPriceOverridden: boolean;
  flatCharge: number | null;
  repeatOrderTotal: number | null;
  firstOrderTotal: number | null;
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

/** Matches the n8n Math Engine's ceilTo2 exactly. Do not "improve" this. */
const ceilTo2 = (n: number) => Math.ceil(n * 100) / 100;

const clampColors = (c: number) => Math.min(3, Math.max(1, Math.floor(c) || 1));
const clampSkus = (n: number) => Math.max(1, Math.floor(n) || 1);

export function calculateQuote(input: QuoteInput, priceOverride?: number | null): QuoteResult {
  const qty = Math.max(0, Math.floor(input.qty) || 0);
  const colors = clampColors(input.colors);
  const skus = clampSkus(input.skus);
  const shared = !!input.sharedFirstColor;

  const totalScreens = colors * skus;
  const filmTotal = CLIENT_RATES.filmPerScreen * totalScreens;
  const screenTotal = CLIENT_RATES.screenPerScreen * totalScreens;

  const setupLines: SetupLine[] = [];
  let setupTotal = 0;
  const ord = (c: number) => (c === 2 ? "2nd" : "3rd");

  if (skus <= 1) {
    setupLines.push({ label: "Setup charge 1st color", amount: CLIENT_RATES.setupFirstColor });
    setupTotal += CLIENT_RATES.setupFirstColor;
    for (let c = 2; c <= colors; c++) {
      setupLines.push({ label: `Setup charge ${ord(c)} color`, amount: CLIENT_RATES.setupAdditionalColor });
      setupTotal += CLIENT_RATES.setupAdditionalColor;
    }
  } else if (shared) {
    setupLines.push({ label: "Setup charge 1st color (all SKU's)", amount: CLIENT_RATES.setupFirstColor });
    setupTotal += CLIENT_RATES.setupFirstColor;
    for (let s = 1; s <= skus; s++) {
      for (let c = 2; c <= colors; c++) {
        setupLines.push({
          label: `Setup charge ${ord(c)} color (SKU ${s})`,
          amount: CLIENT_RATES.setupAdditionalColor,
        });
        setupTotal += CLIENT_RATES.setupAdditionalColor;
      }
    }
  } else {
    for (let s = 1; s <= skus; s++) {
      setupLines.push({ label: `Setup charge 1st color (SKU ${s})`, amount: CLIENT_RATES.setupFirstColor });
      setupTotal += CLIENT_RATES.setupFirstColor;
      for (let c = 2; c <= colors; c++) {
        setupLines.push({
          label: `Setup charge ${ord(c)} color (SKU ${s})`,
          amount: CLIENT_RATES.setupAdditionalColor,
        });
        setupTotal += CLIENT_RATES.setupAdditionalColor;
      }
    }
  }

  let tier: PricingTier = "empty";
  let tierLabel = "Enter a quantity";
  let bookPricePerUnit: number | null = null;
  let flatCharge: number | null = null;

  if (qty >= 1) {
    if (qty <= 110) {
      tier = "flat";
      tierLabel = "Flat minimum, 110 units or less";
      flatCharge = CLIENT_RATES.flatChargeUpTo110[colors - 1];
    } else if (qty < 2000) {
      tier = "balance";
      tierLabel = "Balance rate, 111 to 1,999 units";
      const band =
        CLIENT_RATES.balanceUnder2k.find((b) => qty <= b.upToQty) ??
        CLIENT_RATES.balanceUnder2k[CLIENT_RATES.balanceUnder2k.length - 1];
      bookPricePerUnit = ceilTo2(band.byColor[colors - 1] / qty);
    } else {
      const hit = CLIENT_RATES.tiersByColor[colors].find(([maxQty]) => qty <= maxQty);
      if (hit) {
        tier = "volume";
        tierLabel = "Volume rate, 2,000 units and up";
        bookPricePerUnit = hit[1];
      } else {
        tier = "custom";
        tierLabel = "Over 30,000 units — custom quote";
      }
    }
  }

  const hasOverride =
    priceOverride !== null && priceOverride !== undefined && Number.isFinite(priceOverride) && priceOverride >= 0;

  const pricePerUnit =
    tier === "flat" || bookPricePerUnit === null ? null : hasOverride ? (priceOverride as number) : bookPricePerUnit;

  const isPriceOverridden =
    pricePerUnit !== null && bookPricePerUnit !== null && Math.abs(pricePerUnit - bookPricePerUnit) > 1e-9;

  let repeatOrderTotal: number | null = null;
  let firstOrderTotal: number | null = null;

  if (tier === "flat" && flatCharge !== null) {
    repeatOrderTotal = flatCharge;
    firstOrderTotal = flatCharge + filmTotal + screenTotal;
  } else if (pricePerUnit !== null) {
    repeatOrderTotal = ceilTo2(setupTotal + pricePerUnit * qty);
    firstOrderTotal = ceilTo2(repeatOrderTotal + filmTotal + screenTotal);
  }

  let vendorPrintCost: number | null = null;
  let vendorNote: string | null = null;

  if (qty >= 1) {
    if (qty <= 110) {
      const flat = VENDOR_RATES.flatUpTo110[colors - 1];
      if (flat === null) {
        vendorNote = "No vendor rate on file for 3 colors at 110 units or less.";
      } else {
        vendorPrintCost = flat;
      }
    } else if (qty < 2000) {
      vendorPrintCost = VENDOR_RATES.minPrintUnder2k[colors - 1];
    } else {
      vendorPrintCost =
        qty * VENDOR_RATES.perUnitFrom2k + VENDOR_RATES.setupFrom2k + VENDOR_RATES.screenChangeFrom2k * (colors - 1);
    }
  }

  const vendorFilmCost = totalScreens * VENDOR_RATES.newFilmPerScreen;
  const vendorScreenCost = totalScreens * VENDOR_RATES.newScreenPerScreen;
  const vendorRepeatCost = vendorPrintCost;
  const vendorFirstCost = vendorPrintCost === null ? null : vendorPrintCost + vendorFilmCost + vendorScreenCost;

  const repeatProfit =
    repeatOrderTotal !== null && vendorRepeatCost !== null ? repeatOrderTotal - vendorRepeatCost : null;
  const repeatMargin = repeatProfit !== null && repeatOrderTotal ? repeatProfit / repeatOrderTotal : null;

  const firstProfit = firstOrderTotal !== null && vendorFirstCost !== null ? firstOrderTotal - vendorFirstCost : null;
  const firstMargin = firstProfit !== null && firstOrderTotal ? firstProfit / firstOrderTotal : null;

  return {
    qty,
    colors,
    skus,
    sharedFirstColor: shared,
    totalScreens,
    filmTotal,
    screenTotal,
    setupLines,
    setupTotal,
    tier,
    tierLabel,
    bookPricePerUnit,
    pricePerUnit,
    isPriceOverridden,
    flatCharge,
    repeatOrderTotal,
    firstOrderTotal,
    vendorPrintCost,
    vendorFilmCost,
    vendorScreenCost,
    vendorRepeatCost,
    vendorFirstCost,
    repeatProfit,
    repeatMargin,
    firstProfit,
    firstMargin,
    vendorNote,
  };
}

const money = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Client-facing quote text, matching the n8n Math Engine's formatQuoteBlock.
 * MUST NOT contain any vendor cost or margin figure.
 */
export function formatQuoteText(r: QuoteResult): string {
  const colorWd = r.colors === 1 ? "1 color" : r.colors === 2 ? "2 color" : "3 color";
  const skuNote = r.skus > 1 ? ` (${r.skus} SKU's)` : "";

  let b = `${r.qty.toLocaleString()} units – ${colorWd} print${skuNote}\n\n`;
  b += `Tooling = $0 (zero)\n\n`;
  b += `Film = ${r.totalScreens} @ $${CLIENT_RATES.filmPerScreen} = $${r.filmTotal.toLocaleString()} (one-time charge. No charge on repeat orders if art stays the same)\n`;
  b += `Screen = ${r.totalScreens} @ $${CLIENT_RATES.screenPerScreen} = $${r.screenTotal.toLocaleString()} (one-time charge. No charge on repeat orders if art stays the same)\n\n`;

  if (r.tier !== "flat") {
    for (const line of r.setupLines) {
      b += `${line.label} = $${line.amount.toLocaleString()}\n`;
    }
    b += `\n`;
  }

  if (r.tier === "custom" || r.tier === "empty") {
    b += `Print price = TBD (custom pricing — will follow up with detailed quote)\n\n`;
    b += `Total for 1st order = TBD\n`;
    b += `Total for repeat order = TBD`;
  } else if (r.tier === "flat") {
    b += `Minimum Print Charge = ${money(r.flatCharge as number)}\n\n`;
    b += `Total for 1st order = ${money(r.firstOrderTotal as number)}\n`;
    b += `Total for repeat order = ${money(r.repeatOrderTotal as number)}`;
  } else {
    const colorNote =
      r.colors > 1 ? ` (includes ${r.colors === 2 ? "both colors" : "all " + r.colors + " colors"})` : "";
    b += `Print price = $${(r.pricePerUnit as number).toFixed(PRINT_PRICE_DECIMALS).replace(/0$/, "")}/unit${colorNote}\n\n`;
    b += `Total for 1st order = ${money(r.firstOrderTotal as number)}\n`;
    b += `Total for repeat order = ${money(r.repeatOrderTotal as number)}`;
  }

  return b;
}
