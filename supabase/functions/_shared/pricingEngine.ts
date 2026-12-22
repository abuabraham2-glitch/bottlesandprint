/**
 * Bottles & Print pricing engine. The ONE place client prices and quote wording live.
 * Served to n8n by the price-quote function. No imports, so it runs in the browser and on the server.
 * CLIENT PRICES ONLY. Never add vendor costs or margins to this file.
 */

export const ENGINE_VERSION = "2026-12-21";

export const CLIENT_RATES = {
  filmPerScreen: 75,
  screenPerScreen: 150,
  setupFirstColor: 250,
  /** Every screen after the first: a color change or a SKU change. */
  screenChange: 100,
  /** index 0 = 1 color, 1 = 2 colors, 2 = 3 colors. More colors = priced by hand. */
  flatChargeUpTo110: [325, 375, 425],
  /** total print balance for 111 to 1,999 units */
  balanceUnder2k: [
    { upToQty: 500, byColor: [500, 640, 860] },
    { upToQty: 1000, byColor: [520, 660, 920] },
    { upToQty: 1999, byColor: [560, 740, 1040] },
  ],
  /** [maxQty, pricePerUnit], ascending. Past the last entry = priced by hand. */
  tiersByColor: {
    1: [
      [2500, 0.26], [3000, 0.25], [3500, 0.24], [4000, 0.23], [5500, 0.22], [8000, 0.21],
      [10000, 0.2], [11000, 0.19], [12000, 0.188], [13000, 0.187], [14000, 0.186], [15500, 0.185],
      [17500, 0.184], [19500, 0.183], [22500, 0.182], [26500, 0.181], [30000, 0.18],
    ],
    2: [
      [2500, 0.44], [3000, 0.43], [3500, 0.42], [4000, 0.41], [5500, 0.4], [8000, 0.372],
      [10000, 0.37], [11000, 0.363], [12000, 0.361], [30000, 0.36],
    ],
    3: [
      [2500, 0.66], [3000, 0.65], [3500, 0.63], [4000, 0.62], [5500, 0.6], [8000, 0.56],
      [10000, 0.56], [30000, 0.54],
    ],
  } as Record<number, number[][]>,
};

/** Above this many colors the print price is TBD and Abu prices it himself. */
export const MAX_PRICED_COLORS = 3;

export type PricingTier = "flat" | "balance" | "volume" | "custom";

export interface PriceInput {
  qty: number;
  /** Total print passes. A flat item with 1 color front and 1 color back is 2. */
  colors: number;
  skus?: number;
  /** How many screens are the same on every SKU. */
  sharedScreens?: number;
}

export interface SetupLine {
  label: string;
  amount: number;
  /** Full wording for the quote line. */
  text: string;
}

export interface PriceResult {
  qty: number;
  colors: number;
  skus: number;
  sharedScreens: number;
  totalScreens: number;
  filmTotal: number;
  screenTotal: number;
  setupLines: SetupLine[];
  setupTotal: number;
  tier: PricingTier;
  /** true at 110 units or less, where one minimum charge replaces setup and print */
  isMinimum: boolean;
  bookPricePerUnit: number | null;
  pricePerUnit: number | null;
  flatCharge: number | null;
  firstOrderTotal: number | null;
  repeatOrderTotal: number | null;
}

/** Round up to the cent, ignoring floating-point noise (1310.4000000001 stays 1310.40). */
export const ceilToCent = (n: number) => Math.ceil(Number((n * 100).toFixed(4))) / 100;

const group = (n: number) => n.toLocaleString("en-US");

/** $1,530 for whole dollars, $1,539.30 otherwise. */
export function money(n: number): string {
  const whole = Math.round(n * 100) % 100 === 0;
  const digits = whole ? 0 : 2;
  return "$" + n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** $0.26, $0.185 */
const unitPrice = (n: number) => "$" + n.toFixed(3).replace(/0$/, "");

const ordinal = (n: number) => (n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);

export function priceQuote(input: PriceInput, priceOverride?: number | null): PriceResult {
  const R = CLIENT_RATES;
  const qty = Math.floor(input.qty);
  const colors = Math.floor(input.colors);
  if (!(qty >= 1)) throw new Error("Quantity must be 1 or more");
  if (!(colors >= 1)) throw new Error("Colors must be 1 or more");
  const skus = Math.max(1, Math.floor(input.skus ?? 1) || 1);
  const sharedScreens = skus > 1 ? Math.min(colors, Math.max(0, Math.floor(input.sharedScreens ?? 0) || 0)) : 0;

  const totalScreens = sharedScreens + (colors - sharedScreens) * skus;
  const filmTotal = R.filmPerScreen * totalScreens;
  const screenTotal = R.screenPerScreen * totalScreens;

  const setupLines: SetupLine[] = [
    {
      label: "Setup charge 1st color",
      amount: R.setupFirstColor,
      text: `Setup charge 1st color = ${money(R.setupFirstColor)}`,
    },
  ];
  if (skus > 1) {
    const changes = totalScreens - 1;
    if (changes > 0) {
      const amount = changes * R.screenChange;
      setupLines.push({
        label: "Screen change",
        amount,
        text: `Screen change = ${changes} @ ${money(R.screenChange)} = ${money(amount)}`,
      });
    }
  } else {
    for (let c = 2; c <= colors; c++) {
      const label = `Setup charge ${ordinal(c)} color`;
      setupLines.push({ label, amount: R.screenChange, text: `${label} = ${money(R.screenChange)}` });
    }
  }
  const setupTotal = setupLines.reduce((sum, l) => sum + l.amount, 0);

  const isMinimum = qty <= 110;
  let tier: PricingTier = "custom";
  let flatCharge: number | null = null;
  let bookPricePerUnit: number | null = null;

  if (colors <= MAX_PRICED_COLORS) {
    if (isMinimum) {
      tier = "flat";
      flatCharge = R.flatChargeUpTo110[colors - 1];
    } else if (qty < 2000) {
      tier = "balance";
      const band = R.balanceUnder2k.find((b) => qty <= b.upToQty)!;
      bookPricePerUnit = ceilToCent(band.byColor[colors - 1] / qty);
    } else {
      const hit = R.tiersByColor[colors].find(([maxQty]) => qty <= maxQty);
      if (hit) {
        tier = "volume";
        bookPricePerUnit = hit[1];
      }
    }
  }

  const hasOverride = typeof priceOverride === "number" && Number.isFinite(priceOverride) && priceOverride >= 0;
  const pricePerUnit = isMinimum ? null : hasOverride ? (priceOverride as number) : bookPricePerUnit;

  let repeatOrderTotal: number | null = null;
  if (flatCharge !== null) repeatOrderTotal = flatCharge;
  else if (pricePerUnit !== null) repeatOrderTotal = ceilToCent(setupTotal + pricePerUnit * qty);
  const firstOrderTotal = repeatOrderTotal === null ? null : ceilToCent(repeatOrderTotal + filmTotal + screenTotal);

  return {
    qty, colors, skus, sharedScreens, totalScreens, filmTotal, screenTotal, setupLines, setupTotal,
    tier, isMinimum, bookPricePerUnit, pricePerUnit, flatCharge, firstOrderTotal, repeatOrderTotal,
  };
}

export interface ItemWords {
  component?: string | null;
  material?: string | null;
  size?: string | null;
}

/** The quote, line by line. "" is a blank line. The first line is the title. */
export function quoteLines(r: PriceResult, item?: ItemWords): string[] {
  const R = CLIENT_RATES;
  const component = item?.component || "Bottle";
  const what = item
    ? `${item.size ? item.size + " " : ""}${item.material ? item.material + " " : ""}${component}s`
    : "units";
  const per = item ? component.toLowerCase() : "unit";
  const oneTime = "(one-time charge. No charge on repeat orders if art stays the same)";

  const lines = [
    `${group(r.qty)} ${what} \u2013 ${r.colors} color print${r.skus > 1 ? ` (${r.skus} SKU's)` : ""}`,
    "",
    "Tooling = $0 (zero)",
    "",
    `Film = ${r.totalScreens} @ ${money(R.filmPerScreen)} = ${money(r.filmTotal)} ${oneTime}`,
    `Screen = ${r.totalScreens} @ ${money(R.screenPerScreen)} = ${money(r.screenTotal)} ${oneTime}`,
    "",
  ];

  if (r.isMinimum) {
    lines.push(
      r.flatCharge === null
        ? "Minimum Print Charge = TBD (custom pricing \u2014 will follow up with detailed quote)"
        : `Minimum Print Charge = ${money(r.flatCharge)}`,
    );
  } else {
    lines.push(...r.setupLines.map((l) => l.text), "");
    if (r.pricePerUnit === null) {
      lines.push("Print price = TBD (custom pricing \u2014 will follow up with detailed quote)");
    } else {
      const note = r.colors > 1 ? ` (includes ${r.colors === 2 ? "both" : `all ${r.colors}`} colors)` : "";
      lines.push(`Print price = ${unitPrice(r.pricePerUnit)}/${per}${note}`);
    }
  }

  lines.push(
    "",
    `Total for 1st order = ${r.firstOrderTotal === null ? "TBD" : money(r.firstOrderTotal)}`,
    `Total for repeat order = ${r.repeatOrderTotal === null ? "TBD" : money(r.repeatOrderTotal)}`,
  );
  return lines;
}

export const quoteText = (r: PriceResult, item?: ItemWords) => quoteLines(r, item).join("\n");

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function quoteHtml(r: PriceResult, item?: ItemWords): string {
  const [title, ...rest] = quoteLines(r, item).map(escapeHtml);
  return [`<b><u>${title}</u></b>`, ...rest].join("<br>");
}

/** Accepts 2500, "2500" and "2,500". Anything else is null, never a guess. */
function toWhole(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/,/g, "").trim());
  return Number.isFinite(n) ? Math.floor(n) : null;
}

export type PricedItem =
  | {
      ok: true;
      html: string;
      text: string;
      needs_manual_price: boolean;
      first_order_total: number | null;
      repeat_order_total: number | null;
    }
  | { ok: false; reason: "missing_quantity" | "missing_colors" };

/** Prices the items exactly as the AI extracts them in the n8n workflows. */
export function priceItems(body: unknown): { engine_version: string; results: PricedItem[] } {
  const items = (body as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) throw new Error("items must be a list");
  if (items.length > 50) throw new Error("Too many items (50 max)");

  const results = items.map((raw): PricedItem => {
    const it = (raw ?? {}) as Record<string, unknown>;
    const qty = toWhole(it.quantity);
    const colors = toWhole(it.num_colors);
    if (qty === null || qty < 1) return { ok: false, reason: "missing_quantity" };
    if (colors === null || colors < 1) return { ok: false, reason: "missing_colors" };
    const word = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : null);
    const words = { component: word(it.component), material: word(it.material), size: word(it.size) };
    const r = priceQuote({
      qty,
      colors,
      skus: toWhole(it.num_skus) ?? 1,
      sharedScreens: toWhole(it.shared_screens) ?? (it.shared_first_color === true ? 1 : 0),
    });
    return {
      ok: true,
      html: quoteHtml(r, words),
      text: quoteText(r, words),
      needs_manual_price: r.firstOrderTotal === null,
      first_order_total: r.firstOrderTotal,
      repeat_order_total: r.repeatOrderTotal,
    };
  });
  return { engine_version: ENGINE_VERSION, results };
}
