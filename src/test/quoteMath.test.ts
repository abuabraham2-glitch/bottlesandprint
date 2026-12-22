import { describe, it, expect } from "vitest";
import { calculateQuote, formatQuoteText } from "@/lib/quoteMath";

// Covers #30: on a flat (<=110 unit) quote the setup lines must NOT print
// (they are excluded from the total — the flat minimum replaces setup), and
// the flat line must read "Minimum Print Charge" (no "110 units" wording).

describe("quoteMath — flat (<=110) quote display (#30)", () => {
  const flat = formatQuoteText(calculateQuote({ qty: 100, colors: 1, skus: 1, sharedScreens: 0 }));

  it("is a flat-tier quote", () => {
    const r = calculateQuote({ qty: 100, colors: 1, skus: 1, sharedScreens: 0 });
    expect(r.tier).toBe("flat");
  });

  it("does NOT print any setup line on a flat quote", () => {
    expect(flat).not.toMatch(/Setup charge/);
  });

  it("uses the 'Minimum Print Charge' wording (no unit count)", () => {
    expect(flat).toMatch(/Minimum Print Charge = \$325$/m);
    // Must not carry the old "under 110 units" / "100 units or less" wording
    // on the charge line. (The header's "100 units – 1 color print" qty line is fine.)
    expect(flat).not.toMatch(/Print Charge.*units/);
    expect(flat).not.toMatch(/110 units/);
  });

  it("totals are unchanged by the display fix (setup was never in the total)", () => {
    const r = calculateQuote({ qty: 100, colors: 1, skus: 1, sharedScreens: 0 });
    // flat repeat = flatCharge (325); first = flat + film(75) + screen(150) = 550
    expect(r.repeatOrderTotal).toBe(325);
    expect(r.firstOrderTotal).toBe(550);
  });

  it("flat quote with 3 colors still hides setup (multi-color flat)", () => {
    const txt = formatQuoteText(calculateQuote({ qty: 50, colors: 3, skus: 1, sharedScreens: 0 }));
    expect(txt).not.toMatch(/Setup charge/);
    expect(txt).toMatch(/Minimum Print Charge/);
  });
});

describe("quoteMath — non-flat quotes STILL show setup", () => {
  it("balance-tier (111-1,999) quote prints setup lines", () => {
    const txt = formatQuoteText(calculateQuote({ qty: 500, colors: 1, skus: 1, sharedScreens: 0 }));
    expect(txt).toMatch(/Setup charge 1st color = \$250/);
  });

  it("volume-tier (2,000+) quote prints setup lines", () => {
    const txt = formatQuoteText(calculateQuote({ qty: 3000, colors: 2, skus: 1, sharedScreens: 0 }));
    expect(txt).toMatch(/Setup charge 1st color = \$250/);
    expect(txt).toMatch(/Setup charge 2nd color = \$100/);
  });
});

describe("quoteMath — uses the shared engine and adds vendor numbers", () => {
  it("prices the shared-screen example and counts vendor film and screens on 5, not 8", () => {
    const r = calculateQuote({ qty: 2000, colors: 2, skus: 4, sharedScreens: 1 });
    expect([r.totalScreens, r.firstOrderTotal, r.repeatOrderTotal]).toEqual([5, 2655, 1530]);
    expect([r.vendorFilmCost, r.vendorScreenCost]).toEqual([5 * 43, 5 * 82]);
    // 2,000 x $0.135 + $175 setup + 4 screen changes x $42
    expect(r.vendorPrintCost).toBe(613);
  });

  it("under 2,000 units adds the vendor charge for SKU changes only", () => {
    const cost = (qty: number, colors: number, skus: number, sharedScreens = 0) =>
      calculateQuote({ qty, colors, skus, sharedScreens }).vendorPrintCost;
    expect(cost(500, 1, 4)).toBe(626); // $500 + 3 x $42
    expect(cost(500, 2, 4, 1)).toBe(726); // $600 + 3 x $42
    expect(cost(100, 1, 2)).toBe(267); // $225 + 1 x $42
    expect([cost(100, 1, 1), cost(500, 3, 1)]).toEqual([225, 700]); // single SKU unchanged
  });

  it("keeps single-SKU margins as they were", () => {
    const r = calculateQuote({ qty: 5000, colors: 2, skus: 1, sharedScreens: 0 });
    expect([r.repeatOrderTotal, r.vendorPrintCost]).toEqual([2350, 892]);
    expect(r.repeatProfit).toBeCloseTo(1458, 6);
  });

  it("4 colors: TBD until a price is typed, and never a made-up vendor cost", () => {
    const job = { qty: 2000, colors: 4, skus: 1, sharedScreens: 0 };
    expect(calculateQuote(job).firstOrderTotal).toBeNull();
    const typed = calculateQuote(job, 0.9);
    expect(typed.repeatOrderTotal).toBe(2350);
    expect(typed.repeatProfit).toBeNull();
    expect(typed.vendorNote).toBe("No vendor rate on file for 4 colors.");
  });

  it("handles an empty quantity", () => {
    const r = calculateQuote({ qty: 0, colors: 1, skus: 1, sharedScreens: 0 });
    expect([r.tier, r.firstOrderTotal]).toEqual(["empty", null]);
    expect(formatQuoteText(r)).toBe("Enter a quantity to see the quote.");
  });

  it("never puts vendor numbers in the client text", () => {
    const txt = formatQuoteText(calculateQuote({ qty: 5000, colors: 2, skus: 3, sharedScreens: 1 }));
    expect(txt).not.toMatch(/vendor|margin|profit/i);
  });
});
