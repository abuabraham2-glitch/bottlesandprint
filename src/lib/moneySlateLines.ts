// Works out the invoice and vendor PO lines that are sent to Money Slate.
// Client prices come from the shared pricing engine, vendor costs from quoteMath. No prices live here.
// Money Slate saves these lines on a draft, where any line can still be changed or removed.
import { CLIENT_RATES, priceQuote } from "../../supabase/functions/_shared/pricingEngine";
import { VENDOR_RATES, calculateQuote } from "@/lib/quoteMath";

export interface PushItem {
  item_name?: string | null;
  bottle_size?: string | null;
  bottle_color?: string | null;
  material?: string | null;
  bottle_type?: string | null;
  num_colors?: number | null;
  quantity?: number | null;
}

export interface PushLine {
  product: "Print" | "Setup Charge" | "Screen Change" | "Film" | "Screen";
  quantity: number;
  rate: number;
  /** Print lines only: which entry of `items` this line describes. */
  item_index?: number;
  description?: string;
}

export interface PushLines {
  lines: PushLine[];
  /** true when a print price is not on file and was left at $0 */
  needsPrice: boolean;
  /** set when the order is missing something, so nothing should be sent */
  problem: string | null;
}

interface Entry {
  index: number;
  name: string;
  qty: number;
  colors: number;
}

interface Group {
  entries: Entry[];
  qty: number;
  screens: number;
  maxColors: number;
}

const clean = (v?: string | null) => (v ?? "").trim().toLowerCase().replace(/\s+/g, " ");

function findProblem(items: PushItem[]): string | null {
  if (items.length === 0) return "This order has no items. Add one, then push again.";
  for (const item of items) {
    const missing = [
      Number(item.quantity) >= 1 ? null : "quantity",
      Number(item.num_colors) >= 1 ? null : "number of colors",
    ].filter(Boolean);
    if (missing.length) return `Add the ${missing.join(" and ")} for ${item.item_name || "the item"}, then push again.`;
  }
  return null;
}

/** Items on the same bottle run as one job: one setup, then a screen change for every screen after the first. */
function groupByBottle(items: PushItem[]): Group[] {
  const groups = new Map<string, Group>();
  items.forEach((item, index) => {
    const key = [item.bottle_type, item.bottle_size, item.material, item.bottle_color].map(clean).join("|");
    const group = groups.get(key) ?? { entries: [], qty: 0, screens: 0, maxColors: 0 };
    const qty = Math.floor(Number(item.quantity));
    const colors = Math.floor(Number(item.num_colors));
    group.entries.push({ index, name: item.item_name || "", qty, colors });
    group.qty += qty;
    group.screens += colors;
    group.maxColors = Math.max(group.maxColors, colors);
    groups.set(key, group);
  });
  return [...groups.values()];
}

/** Splits one flat amount across the items by quantity, so the lines add up to it exactly. */
function splitFlat(entries: Entry[], amount: number): number[] {
  const totalQty = entries.reduce((sum, e) => sum + e.qty, 0);
  let centsLeft = Math.round(amount * 100);
  return entries.map((e, i) => {
    const cents = i === entries.length - 1 ? centsLeft : Math.round((amount * 100 * e.qty) / totalQty);
    centsLeft -= cents;
    return Number((cents / 100 / e.qty).toFixed(8));
  });
}

interface GroupPrice {
  /** price per unit for each entry, null = not on file */
  rates: (number | null)[];
  setup: number;
  changes: number;
}

function build(
  items: PushItem[],
  price: (group: Group) => GroupPrice,
  fees: { screenChange: number; film: number; screen: number },
): PushLines {
  const problem = findProblem(items);
  if (problem) return { lines: [], needsPrice: false, problem };

  const groups = groupByBottle(items);
  const lines: PushLine[] = [];
  let needsPrice = false;
  let screens = 0;

  for (const group of groups) {
    const { rates, setup, changes } = price(group);
    // With more than one kind of bottle, say which items each setup belongs to.
    const note = groups.length > 1 ? { description: group.entries.map((e) => e.name).filter(Boolean).join(", ") } : {};
    group.entries.forEach((e, i) => {
      if (rates[i] === null) needsPrice = true;
      lines.push({ product: "Print", item_index: e.index, quantity: e.qty, rate: rates[i] ?? 0 });
    });
    if (setup > 0) lines.push({ product: "Setup Charge", quantity: 1, rate: setup, ...note });
    if (changes > 0) lines.push({ product: "Screen Change", quantity: changes, rate: fees.screenChange, ...note });
    screens += group.screens;
  }

  // Always listed. The app does not decide if film and screens are new: Abu removes them on a repeat.
  lines.push({ product: "Film", quantity: screens, rate: fees.film });
  lines.push({ product: "Screen", quantity: screens, rate: fees.screen });
  return { lines, needsPrice, problem: null };
}

/** Client invoice lines, at the shared engine's prices. */
export function invoiceLines(items: PushItem[]): PushLines {
  return build(
    items,
    (group) => {
      const { flatCharge, isMinimum } = priceQuote({ qty: group.qty, colors: group.maxColors });
      if (isMinimum) {
        const rates = flatCharge === null ? group.entries.map(() => null) : splitFlat(group.entries, flatCharge);
        return { rates, setup: 0, changes: 0 };
      }
      return {
        rates: group.entries.map((e) => priceQuote({ qty: group.qty, colors: e.colors }).pricePerUnit),
        setup: CLIENT_RATES.setupFirstColor,
        changes: group.screens - 1,
      };
    },
    { screenChange: CLIENT_RATES.screenChange, film: CLIENT_RATES.filmPerScreen, screen: CLIENT_RATES.screenPerScreen },
  );
}

/** Vendor PO lines, at the vendor's costs. */
export function vendorPoLines(items: PushItem[]): PushLines {
  return build(
    items,
    (group) => {
      const cost = calculateQuote({ qty: group.qty, colors: group.maxColors, skus: 1, sharedScreens: 0 }).vendorPrintCost;
      if (group.qty >= 2000) {
        return {
          rates: group.entries.map(() => (cost === null ? null : VENDOR_RATES.perUnitFrom2k)),
          setup: VENDOR_RATES.setupFrom2k,
          changes: group.screens - 1,
        };
      }
      // Under 2,000 units the vendor's minimum covers setup and the color changes, not the extra items.
      return {
        rates: cost === null ? group.entries.map(() => null) : splitFlat(group.entries, cost),
        setup: 0,
        changes: group.screens - group.maxColors,
      };
    },
    {
      screenChange: VENDOR_RATES.screenChange,
      film: VENDOR_RATES.newFilmPerScreen,
      screen: VENDOR_RATES.newScreenPerScreen,
    },
  );
}
