import { describe, it, expect } from "vitest";
import { money, priceItems, priceQuote, quoteText } from "../../supabase/functions/_shared/pricingEngine";

describe("pricing engine", () => {
  it("prices Abu's shared-screen example: 4 SKUs, 2 colors, 1 shared screen", () => {
    const r = priceQuote({ qty: 2000, colors: 2, skus: 4, sharedScreens: 1 });
    expect([r.totalScreens, r.filmTotal, r.screenTotal, r.setupTotal]).toEqual([5, 375, 750, 650]);
    expect([r.firstOrderTotal, r.repeatOrderTotal]).toEqual([2655, 1530]);
    expect(quoteText(r)).toBe(
      [
        "2,000 units \u2013 2 color print (4 SKU's)",
        "",
        "Tooling = $0 (zero)",
        "",
        "Film = 5 @ $75 = $375 (one-time charge. No charge on repeat orders if art stays the same)",
        "Screen = 5 @ $150 = $750 (one-time charge. No charge on repeat orders if art stays the same)",
        "",
        "Setup charge 1st color = $250",
        "Screen change = 4 @ $100 = $400",
        "",
        "Print price = $0.44/unit (includes both colors)",
        "",
        "Total for 1st order = $2,655",
        "Total for repeat order = $1,530",
      ].join("\n"),
    );
  });

  it("prices 4 SKUs, 1 color, nothing shared as 1 setup + 3 screen changes", () => {
    const r = priceQuote({ qty: 2000, colors: 1, skus: 4 });
    expect([r.setupTotal, r.firstOrderTotal, r.repeatOrderTotal]).toEqual([550, 1970, 1070]);
  });

  it("shows cents only when there are cents", () => {
    expect([1530, 1539.36, 1539.3, 325].map(money)).toEqual(["$1,530", "$1,539.36", "$1,539.30", "$325"]);
  });

  it("does not add a stray cent", () => {
    expect(priceQuote({ qty: 120, colors: 3 }).repeatOrderTotal).toBe(1310.4);
  });

  it("never prices 4 or more colors, but still counts film, screens and setup", () => {
    const r = priceQuote({ qty: 2000, colors: 4 });
    expect([r.filmTotal, r.screenTotal, r.setupTotal]).toEqual([300, 600, 550]);
    expect([r.pricePerUnit, r.firstOrderTotal, r.repeatOrderTotal]).toEqual([null, null, null]);
    expect(quoteText(r)).toContain("4 color print");
    expect(quoteText(r)).toContain("Print price = TBD");
    const small = quoteText(priceQuote({ qty: 100, colors: 4 }));
    expect(small).toContain("Minimum Print Charge = TBD");
    expect(small).not.toContain("Setup charge");
  });

  it("gives totals on a 4 color job once Abu enters a price", () => {
    expect(priceQuote({ qty: 2000, colors: 4 }, 0.9).repeatOrderTotal).toBe(2350);
  });

  it("uses one minimum charge at 110 units and setup from 111", () => {
    expect(priceQuote({ qty: 110, colors: 1 }).repeatOrderTotal).toBe(325);
    expect(quoteText(priceQuote({ qty: 110, colors: 1 }))).not.toContain("Setup charge");
    expect(quoteText(priceQuote({ qty: 111, colors: 1 }))).toContain("Setup charge 1st color = $250");
  });

  it("goes to TBD above 30,000 units", () => {
    expect(priceQuote({ qty: 30000, colors: 1 }).pricePerUnit).toBe(0.18);
    expect(priceQuote({ qty: 30001, colors: 1 }).firstOrderTotal).toBeNull();
  });

  it("reads items the way the workflows send them and never guesses", () => {
    const { results } = priceItems({
      items: [
        { quantity: "2,500", num_colors: 1, component: "Jar", material: "glass", size: "8oz" },
        { quantity: null, num_colors: 1 },
        { quantity: 500, num_colors: null },
      ],
    });
    expect(results[0]).toMatchObject({ ok: true, first_order_total: 1125, needs_manual_price: false });
    expect((results[0] as any).html).toMatch(/^<b><u>2,500 8oz glass Jars \u2013 1 color print<\/u><\/b><br><br>Tooling/);
    expect(results[1]).toEqual({ ok: false, reason: "missing_quantity" });
    expect(results[2]).toEqual({ ok: false, reason: "missing_colors" });
    expect(() => priceItems({})).toThrow();
  });

  it("never exposes vendor numbers", () => {
    expect(JSON.stringify(priceItems({ items: [{ quantity: 5000, num_colors: 2 }] }))).not.toMatch(/vendor|margin|profit/i);
  });
});
