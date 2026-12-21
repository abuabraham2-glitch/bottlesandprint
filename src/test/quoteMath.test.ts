import { describe, it, expect } from "vitest";
import { calculateQuote, formatQuoteText } from "@/lib/quoteMath";

// Covers #30: on a flat (<=110 unit) quote the setup lines must NOT print
// (they are excluded from the total — the flat minimum replaces setup), and
// the flat line must read "Minimum Print Charge" (no "110 units" wording).

describe("quoteMath — flat (<=110) quote display (#30)", () => {
  const flat = formatQuoteText(calculateQuote({ qty: 100, colors: 1, skus: 1, sharedFirstColor: false }));

  it("is a flat-tier quote", () => {
    const r = calculateQuote({ qty: 100, colors: 1, skus: 1, sharedFirstColor: false });
    expect(r.tier).toBe("flat");
  });

  it("does NOT print any setup line on a flat quote", () => {
    expect(flat).not.toMatch(/Setup charge/);
  });

  it("uses the 'Minimum Print Charge' wording (no unit count)", () => {
    expect(flat).toMatch(/Minimum Print Charge = \$325\.00/);
    // Must not carry the old "under 110 units" / "100 units or less" wording
    // on the charge line. (The header's "100 units – 1 color print" qty line is fine.)
    expect(flat).not.toMatch(/Print Charge.*units/);
    expect(flat).not.toMatch(/110 units/);
  });

  it("totals are unchanged by the display fix (setup was never in the total)", () => {
    const r = calculateQuote({ qty: 100, colors: 1, skus: 1, sharedFirstColor: false });
    // flat repeat = flatCharge (325); first = flat + film(75) + screen(150) = 550
    expect(r.repeatOrderTotal).toBe(325);
    expect(r.firstOrderTotal).toBe(550);
  });

  it("flat quote with 3 colors still hides setup (multi-color flat)", () => {
    const txt = formatQuoteText(calculateQuote({ qty: 50, colors: 3, skus: 1, sharedFirstColor: false }));
    expect(txt).not.toMatch(/Setup charge/);
    expect(txt).toMatch(/Minimum Print Charge/);
  });
});

describe("quoteMath — non-flat quotes STILL show setup", () => {
  it("balance-tier (111-1,999) quote prints setup lines", () => {
    const txt = formatQuoteText(calculateQuote({ qty: 500, colors: 1, skus: 1, sharedFirstColor: false }));
    expect(txt).toMatch(/Setup charge 1st color = \$250/);
  });

  it("volume-tier (2,000+) quote prints setup lines", () => {
    const txt = formatQuoteText(calculateQuote({ qty: 3000, colors: 2, skus: 1, sharedFirstColor: false }));
    expect(txt).toMatch(/Setup charge 1st color = \$250/);
    expect(txt).toMatch(/Setup charge 2nd color = \$100/);
  });
});
