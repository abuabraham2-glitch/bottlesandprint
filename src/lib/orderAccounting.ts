// Small rules for the PO & Invoice section and the stage emails on the order page.
import type { Order } from "@/lib/data";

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
 * An order reviewed without a number was invoiced outside the app, so it is never billed again here.
 */
export function ordersOnSameInvoice(order: Order, related: Order[]): Order[] {
  return [
    order,
    ...related.filter((o) =>
      order.invoice_num ? o.invoice_num === order.invoice_num : !o.invoice_num && !o.invoice_reviewed,
    ),
  ];
}

/** What is actually true about an invoice or PO, based on whether it has a number. */
export function docStatus(number: string | null | undefined, reviewed: boolean | null | undefined): string {
  if (!number) return reviewed ? "Reviewed, no number" : "Not created yet";
  return reviewed ? "Reviewed" : "Needs review";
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
