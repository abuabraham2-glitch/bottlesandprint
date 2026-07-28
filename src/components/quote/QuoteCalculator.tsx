import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Copy, Check, RotateCcw } from "lucide-react";
import { calculateQuote, formatQuoteText } from "@/lib/quoteMath";

const money = (n: number) =>
  "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const digitsOnly = (v: string) => v.replace(/[^0-9]/g, "");
const decimalOnly = (v: string) => v.replace(/[^0-9.]/g, "");

const NUM_INPUT =
  "rounded-[9px] border-[1.5px] border-border-mid h-10 " +
  "[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

export default function QuoteCalculator() {
  const [qty, setQty] = useState("5000");
  const [colors, setColors] = useState("2");
  const [skus, setSkus] = useState("1");
  const [shared, setShared] = useState("no");
  const [priceOverride, setPriceOverride] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const result = useMemo(
    () =>
      calculateQuote(
        {
          qty: parseInt(qty, 10) || 0,
          colors: parseInt(colors, 10) || 1,
          skus: parseInt(skus, 10) || 1,
          sharedFirstColor: shared === "yes",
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
          <Label htmlFor="calc-colors" className="text-xs text-muted-foreground">Colors (1 to 3)</Label>
          <Input
            id="calc-colors"
            inputMode="numeric"
            value={colors}
            onChange={(e) => setInput(setColors)(e.target.value)}
            onBlur={() => clampOnBlur(colors, setColors, 1, 3)}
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
          <Label className="text-xs text-muted-foreground">Shared 1st color</Label>
          <Select value={shared} onValueChange={(v) => { setShared(v); setPriceOverride(null); }}>
            <SelectTrigger className="rounded-[9px] border-[1.5px] border-border-mid h-10">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="no">No</SelectItem>
              <SelectItem value="yes">Yes</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <p className="text-xs font-medium text-muted-foreground">{result.tierLabel}</p>

      {/* Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border-[1.5px] border-border-mid p-4">
          <p className="text-xs text-muted-foreground">First order</p>
          <p className="text-2xl font-bold text-foreground mt-1">
            {result.firstOrderTotal === null ? "Custom" : money(result.firstOrderTotal)}
          </p>
          <p className="text-xs text-muted-foreground mt-1">includes film and screens</p>
        </div>
        <div className="rounded-xl border-[1.5px] border-border-mid p-4">
          <p className="text-xs text-muted-foreground">Repeat order</p>
          <p className="text-2xl font-bold text-foreground mt-1">
            {result.repeatOrderTotal === null ? "Custom" : money(result.repeatOrderTotal)}
          </p>
          <p className="text-xs text-muted-foreground mt-1">setup and print only</p>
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
              disabled={result.bookPricePerUnit === null}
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
          <p className="text-sm text-muted-foreground">{result.vendorNote}</p>
        ) : result.repeatProfit === null ? (
          <p className="text-sm text-muted-foreground">Custom quote — price by hand.</p>
        ) : (
          <div className="space-y-1.5">
            {marginRow("Repeat order margin", result.repeatProfit, result.repeatMargin)}
            {marginRow("First order margin", result.firstProfit, result.firstMargin)}
          </div>
        )}
      </div>

      {/* Breakdown */}
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">Breakdown</h2>
        <pre className="whitespace-pre-wrap text-sm text-foreground rounded-xl border-[1.5px] border-border-mid bg-muted/40 p-4 font-sans">
          {formatQuoteText(result)}
        </pre>
        <Button type="button" variant="outline" onClick={handleCopy} className="rounded-[9px]">
          {copied ? <Check size={14} className="mr-1.5" /> : <Copy size={14} className="mr-1.5" />}
          {copied ? "Copied" : "Copy quote text"}
        </Button>
      </div>
    </div>
  );
}
