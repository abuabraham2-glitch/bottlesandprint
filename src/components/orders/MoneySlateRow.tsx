import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { DocStatus } from "@/lib/orderAccounting";

/** One line: where the invoice or PO stands, and the one button that creates it. */
export function MoneySlateRow({
  kind,
  number,
  status,
  createLabel,
  busy,
  onCreate,
}: {
  kind: "Invoice" | "Vendor PO";
  number: string | null;
  status: DocStatus;
  createLabel: string;
  busy: boolean;
  onCreate: () => void;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const color = { none: "text-muted-foreground", waiting: "text-amber-600", done: "text-green-600" }[status.tone];

  return (
    <div className="flex justify-between items-center gap-2">
      <span className={`text-xs font-semibold whitespace-nowrap ${color}`}>{status.text}</span>
      <Button
        variant={number ? "ghost" : "outline"}
        size="sm"
        className="h-7 text-xs"
        disabled={busy}
        onClick={() => (number ? setConfirmOpen(true) : onCreate())}
      >
        {busy ? "Creating…" : number ? "Create again" : createLabel}
      </Button>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {kind} {number} already exists
            </AlertDialogTitle>
            <AlertDialogDescription>
              This makes a second one in Money Slate with a new number. If you only need a change, edit {number} in Money
              Slate instead. If you do want a new one, delete {number} there so you don't end up with both.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onCreate}>Create a new one</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
