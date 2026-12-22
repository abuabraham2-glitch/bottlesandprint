import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Copy, Check, RotateCcw } from "lucide-react";
import { calculateQuote, formatQuoteText, money } from "@/lib/quoteMath";

const digitsOnly = (v: string) => v.replace(/[^0-9]/g, "");
const decimalOnly = (v: string) => v.replace(/[^0-9.]/g, "");

const NUM_INPUT =
  "rounded-[9px] border-[1.5px] border-border-mid h-10 " +
  "[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

export default function QuoteCalculator() {
  const [qty, setQty] = useState("5000");
  const [colors, setColors] = useState("2");
  const [skus, setSkus] = useState("1");
  const [shared, setShared] = useState("0");
  const [priceOverride, setPriceOverride] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const result = useMemo(
    () =>
      calculateQuote(
        {
          qty: parseInt(qty, 10) || 0,
          colors: parseInt(colors, 10) || 1,
          skus: parseInt(skus, 10) || 1,
          sharedScreens: parseInt(shared, 10) || 0,
        },
        priceOverride === null ? null : parseFloat(priceOverride)
      ),
    [qty, colors, skus, shared, priceOverride]
  );

  const setInput = (setter: (v: string) => void) => (v: string) => {
    setter(digitsOnly(v));
    setPriceOverride(null);
  };

  const clampOnBlur = (
    value: string,
    setter: (v: string) => void,
    lo: number,
    hi: number
  ) => {
    const n = parseInt(value, 10);
    setter(String(Number.isNaN(n) ? lo : Math.min(hi, Math.max(lo, n))));
  };

  const priceField =
    priceOverride !== null
      ? priceOverride
      : result.bookPricePerUnit !== null
      ? String(result.bookPricePerUnit)
      : "";

  const deltaCents =
    result.isPriceOverridden && result.bookPricePerUnit !== null && result.pricePerUnit !== null
      ? (result.pricePerUnit - result.bookPricePerUnit) * 100
      : null;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(formatQuoteText(result));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const marginRow = (
    label: string,
    profit: number | null,
    margin: number | null
  ) => {
    if (profit === null || margin === null) return null;
    const tone =
      profit < 0 ? "text-destructive" : margin < 0.25 ? "text-warning" : "text-success";
    return (
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className={`font-semibold ${tone}`}>
          {money(profit)} · {(margin * 100).toFixed(1)}%
        </span>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Inputs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="calc-qty" className="text-xs text-muted-foreground">Units</Label>
          <Input
            id="calc-qty"
            inputMode="numeric"
            value={qty}
            onChange={(e) => setInput(setQty)(e.target.value)}
            onBlur={() => clampOnBlur(qty, setQty, 1, 10000000)}
            className={NUM_INPUT}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="calc-colors" className="text-xs text-muted-foreground">Colors (front + back)</Label>
          <Input
            id="calc-colors"
            inputMode="numeric"
            value={colors}
            onChange={(e) => setInput(setColors)(e.target.value)}
            onBlur={() => clampOnBlur(colors, setColors, 1, 12)}
            className={NUM_INPUT}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="calc-skus" className="text-xs text-muted-foreground">SKUs</Label>
          <Input
            id="calc-skus"
            inputMode="numeric"
            value={skus}
            onChange={(e) => setInput(setSkus)(e.target.value)}
            onBlur={() => clampOnBlur(skus, setSkus, 1, 999)}
            className={NUM_INPUT}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="calc-shared" className="text-xs text-muted-foreground">Shared screens</Label>
          <Input
            id="calc-shared"
            inputMode="numeric"
            value={result.skus > 1 ? shared : "0"}
            disabled={result.skus <= 1}
            onChange={(e) => setInput(setShared)(e.target.value)}
            onBlur={() => clampOnBlur(shared, setShared, 0, result.colors)}
            className={NUM_INPUT}
          />
        </div>
      </div>

      <div className="space-y-1">
        <p className="text-xs font-medium text-muted-foreground">{result.tierLabel}</p>
        {result.skus > 1 && (
          <p className="text-xs text-muted-foreground">
            {result.totalScreens} screens total: {result.sharedScreens} shared by all {result.skus} SKUs,{" "}
            {result.totalScreens - result.sharedScreens} different
          </p>
        )}
      </div>

      {/* Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl bg-warning/10 p-4">
          <p className="text-xs text-warning">First order</p>
          <p className="text-2xl font-bold text-warning mt-1">
            {result.firstOrderTotal === null ? "TBD" : money(result.firstOrderTotal)}
          </p>
          <p className="text-xs text-warning/80 mt-1">includes film and screens</p>
        </div>
        <div className="rounded-xl bg-success/10 p-4">
          <p className="text-xs text-success">Repeat order</p>
          <p className="text-2xl font-bold text-success mt-1">
            {result.repeatOrderTotal === null ? "TBD" : money(result.repeatOrderTotal)}
          </p>
          <p className="text-xs text-success/80 mt-1">setup and print only</p>
        </div>
      </div>

      {/* Internal: price override + margins */}
      <div className="rounded-xl border-[1.5px] border-border-mid p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="calc-price" className="text-xs text-muted-foreground">Price per unit</Label>
            <Input
              id="calc-price"
              inputMode="decimal"
              value={priceField}
              disabled={result.tier === "empty" || result.isMinimum}
              onChange={(e) => setPriceOverride(decimalOnly(e.target.value))}
              className={`${NUM_INPUT} w-24`}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-10"
            onClick={() => setPriceOverride(null)}
          >
            <RotateCcw size={14} className="mr-1.5" /> Book rate
          </Button>
          {deltaCents !== null && (
            <span className="text-xs text-muted-foreground pb-3">
              {deltaCents > 0 ? "+" : ""}{deltaCents.toFixed(1)}¢ vs book
            </span>
          )}
        </div>

        {result.vendorNote ? (
          <p className="text-sm text-destructive">{result.vendorNote}</p>
        ) : result.repeatProfit === null ? (
          <p className="text-sm text-muted-foreground">Enter a price per unit to see totals and margin.</p>
        ) : (
          <div className="space-y-1.5">
            {marginRow("Repeat order margin", result.repeatProfit, result.repeatMargin)}
            {marginRow("First order margin", result.firstProfit, result.firstMargin)}
            {result.skus > 1 && result.qty < 2000 && (
              <p className="text-xs text-muted-foreground">Does not include the vendor charge for SKU changes.</p>
            )}
          </div>
        )}
      </div>

      {/* Breakdown */}
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">Breakdown</h2>
        <pre className="whitespace-pre-wrap text-sm text-foreground rounded-xl border-[1.5px] border-border-mid bg-muted/40 p-4 font-sans">
          {formatQuoteText(result)}
        </pre>
        <Button type="button" variant="outline" disabled={result.tier === "empty"} onClick={handleCopy} className="rounded-[9px]">
          {copied ? <Check size={14} className="mr-1.5" /> : <Copy size={14} className="mr-1.5" />}
          {copied ? "Copied" : "Copy quote text"}
        </Button>
      </div>
    </div>
  );
}
