// Small rules for the PO & Invoice section and the stage emails on the order page.
import type { Order } from "@/lib/data";
import type { MoneySlateStatus } from "@/lib/quickbooks";

/** Today's date in California as YYYY-MM-DD. toISOString() would give tomorrow's date from 4pm Pacific. */
export function todayPacific(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
}

/** Active orders for the same client on the same client PO, not counting this one. */
export function ordersOnSamePo(order: Order, all: Order[]): Order[] {
  if (!order.client_po) return [];
  return all.filter(
    (o) => o.id !== order.id && o.client_id === order.client_id && o.client_po === order.client_po && !o.archived,
  );
}

/**
 * Orders that share a client PO are billed together on ONE invoice.
 * Returns this order plus the related ones in the same position: not invoiced yet, or already on the same invoice.
 * An order marked done without a number was invoiced outside the app, so it is never billed again here.
 */
export function ordersOnSameInvoice(order: Order, related: Order[]): Order[] {
  return [
    order,
    ...related.filter((o) =>
      order.invoice_num ? o.invoice_num === order.invoice_num : !o.invoice_num && !o.invoice_reviewed,
    ),
  ];
}

/**
 * Names one click on Create, so Money Slate can tell a retry from a new document.
 * The same orders with the same current number always give the same name, even after a page refresh.
 * "Create again" has the current number in it, so it makes a new one.
 */
export function createRequestId(kind: "invoice" | "po", orderIds: string[], currentNumber: string | null | undefined): string {
  return `${kind}:${[...orderIds].sort().join(",")}:after:${currentNumber?.trim() || "none"}`;
}

export interface DocStatus {
  text: string;
  tone: "none" | "waiting" | "done";
}

/**
 * What to show for an invoice or vendor PO.
 * done = the order's own yes/no (columns invoice_reviewed and vendor_po_reviewed, names kept from the old checkboxes).
 * live = what Money Slate says. undefined = still asking, null = could not be reached.
 */
export function docStatus(
  number: string | null | undefined,
  done: boolean | null | undefined,
  live: MoneySlateStatus | null | undefined,
): DocStatus {
  if (!number) return done ? { text: "Handled outside the app", tone: "done" } : { text: "Not created yet", tone: "none" };
  if (live?.sent) {
    const day = live.sentAt
      ? new Date(live.sentAt).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "numeric", day: "numeric" })
      : "";
    return { text: day ? `Sent ${day}` : "Sent", tone: "done" };
  }
  if (done) return { text: "Marked done", tone: "done" };
  if (live === undefined) return { text: "Checking…", tone: "none" };
  if (live === null) return { text: "Could not check Money Slate", tone: "waiting" };
  return { text: live.found ? "Not sent yet" : "Not found in Money Slate", tone: "waiting" };
}

export interface EmailableClient {
  company?: string | null;
  email?: string | null;
  contact_name?: string | null;
  orders_email?: string | null;
  orders_contact_name?: string | null;
  ap_email?: string | null;
  ap_contact_name?: string | null;
}

/**
 * Who gets a stage email. "Order is Complete" carries the payment details, so accounts payable comes first.
 * Then the orders contact, then the old email field that older clients still have. null = no email on file.
 */
export function stageEmailContact(
  client: EmailableClient | null | undefined,
  stage: "completed" | "to_ship",
): { email: string; name: string } | null {
  if (!client) return null;
  const options = [
    ...(stage === "completed" ? [[client.ap_email, client.ap_contact_name]] : []),
    [client.orders_email, client.orders_contact_name],
    [client.email, client.contact_name],
  ];
  for (const [email, name] of options) {
    if (email?.trim()) return { email: email.trim(), name: name?.trim() || client.company || "there" };
  }
  return null;
}
