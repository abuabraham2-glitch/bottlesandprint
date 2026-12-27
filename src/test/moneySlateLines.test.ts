import { describe, expect, it } from "vitest";
import { invoiceLines, vendorPoLines, type PushItem, type PushLines } from "@/lib/moneySlateLines";
import { calculateQuote } from "@/lib/quoteMath";

const item = (quantity: number | null, num_colors: number | null, extra: Partial<PushItem> = {}): PushItem => ({
  item_name: "Item",
  bottle_type: "Bottle",
  bottle_size: "2oz",
  material: "Glass",
  bottle_color: "Clear",
  num_colors,
  quantity,
  ...extra,
});
const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** Added up the way Money Slate does it: each line rounded to the cent. */
const total = (r: PushLines) => cents(r.lines.reduce((sum, l) => sum + cents(l.quantity * l.rate), 0));
const short = (r: PushLines) => r.lines.map((l) => [l.product, l.quantity, l.rate]);

describe("lines sent to Money Slate", () => {
  it("prices the Dec 26 test job: 50 units, 1 color", () => {
    expect(short(invoiceLines([item(50, 1)]))).toEqual([["Print", 50, 6.5], ["Film", 1, 75], ["Screen", 1, 150]]);
    expect(total(invoiceLines([item(50, 1)]))).toBe(550);
    expect(short(vendorPoLines([item(50, 1)]))).toEqual([["Print", 50, 4.5], ["Film", 1, 43], ["Screen", 1, 82]]);
    expect(total(vendorPoLines([item(50, 1)]))).toBe(350);
  });

  it("matches real invoices 1360 and 1361 and vendor POs 1386 and 1387", () => {
    expect(total(invoiceLines([item(108, 1)]))).toBe(550);
    expect(total(invoiceLines([item(600, 1)]))).toBe(997);
    expect(short(vendorPoLines([item(500, 2)]))[0]).toEqual(["Print", 500, 1.2]);
    expect(total(vendorPoLines([item(500, 1)]))).toBe(625);
  });

  it("always totals the same as the quote calculator", () => {
    for (const qty of [1, 7, 50, 110, 111, 333, 500, 999, 1000, 1301, 1999, 2000, 2500, 5001, 15500, 30000])
      for (const colors of [1, 2, 3])
        for (const skus of [1, 2, 3, 5]) {
          if (qty < skus) continue;
          const each = Math.floor(qty / skus);
          const items = Array.from({ length: skus }, (_, i) => item(i ? each : qty - each * (skus - 1), colors));
          const quote = calculateQuote({ qty, colors, skus, sharedScreens: 0 });
          // Each line rounds to the cent, so a split order can differ by a cent per item.
          expect(Math.abs(total(invoiceLines(items)) - quote.firstOrderTotal!)).toBeLessThan(0.0101 * skus);
          const po = vendorPoLines(items);
          expect(po.needsPrice).toBe(quote.vendorFirstCost === null);
          if (quote.vendorFirstCost !== null)
            expect(Math.abs(total(po) - quote.vendorFirstCost)).toBeLessThan(0.0101 * skus);
        }
  });

  it("same bottle: combined quantity, one setup, one screen change per extra screen", () => {
    const r = invoiceLines([item(1000, 1), item(550, 1), item(500, 1), item(1000, 1), item(800, 1)]);
    expect(short(r).slice(4)).toEqual([
      ["Print", 800, 0.23], ["Setup Charge", 1, 250], ["Screen Change", 4, 100], ["Film", 5, 75], ["Screen", 5, 150],
    ]);
  });

  it("same bottle, different number of colors: still one setup, each item at its own rate", () => {
    const r = invoiceLines([item(2000, 3), item(2000, 2)]);
    expect(short(r)).toEqual([
      ["Print", 2000, 0.62], ["Print", 2000, 0.41], ["Setup Charge", 1, 250], ["Screen Change", 4, 100],
      ["Film", 5, 75], ["Screen", 5, 150],
    ]);
  });

  it("different bottles: each gets its own setup and its own quantity rate", () => {
    const r = invoiceLines([item(2970, 1, { item_name: "Jar" }), item(2970, 1, { item_name: "Lid", bottle_type: "Lid" })]);
    expect(short(r)).toEqual([
      ["Print", 2970, 0.25], ["Setup Charge", 1, 250], ["Print", 2970, 0.25], ["Setup Charge", 1, 250],
      ["Film", 2, 75], ["Screen", 2, 150],
    ]);
    expect(r.lines.filter((l) => l.product === "Setup Charge").map((l) => l.description)).toEqual(["Jar", "Lid"]);
    expect(r.lines.filter((l) => l.product === "Print").map((l) => l.item_index)).toEqual([0, 1]);
  });

  it("ignores spacing and capitals when comparing bottles", () => {
    const r = invoiceLines([item(1000, 1), item(1000, 1, { bottle_type: " bottle ", bottle_size: "2OZ" })]);
    expect(r.lines.filter((l) => l.product === "Setup Charge")).toHaveLength(1);
  });

  it("leaves print at $0 and says so when there is no price on file", () => {
    for (const r of [invoiceLines([item(5000, 4)]), invoiceLines([item(40000, 1)]), vendorPoLines([item(5000, 4)]), vendorPoLines([item(50, 3)])]) {
      expect(r.needsPrice).toBe(true);
      expect(r.lines[0].rate).toBe(0);
    }
    expect(invoiceLines([item(5000, 1)]).needsPrice).toBe(false);
  });

  it("stops when the order has no items, quantity or colors", () => {
    expect(invoiceLines([]).problem).toMatch(/no items/);
    expect(invoiceLines([item(null, null, { item_name: "Mist" })]).problem).toBe(
      "Add the quantity and number of colors for Mist, then push again.",
    );
    expect(vendorPoLines([item(100, 1), item(100, 0)]).problem).toMatch(/number of colors/);
  });
});
