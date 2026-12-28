// Money Slate is the only accounting system. QuickBooks was removed in December 2026.
// The file keeps its old name so existing imports still work.
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

const MONEYSLATE_URL = "https://moneyslate.lovable.app/api/command-center";
const MONEYSLATE_API_KEY = "5ebd79350fd9eba9706751108ab83aec15d1b8d1c9690ba3";

export async function getNextSequenceNumber(counterName: string): Promise<number | null> {
  try {
    const { data, error } = await supabase.rpc("get_next_sequence_number", { p_counter_name: counterName });
    if (error) {
      console.error("Failed to get sequence number:", error);
      return null;
    }
    return data as number;
  } catch {
    return null;
  }
}

export async function pushToMoneySlate(payload: Record<string, any>, opts?: { quiet?: boolean }): Promise<boolean> {
  const quiet = opts?.quiet === true;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(MONEYSLATE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": MONEYSLATE_API_KEY },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    let json: any = null;
    try {
      json = await res.json();
    } catch {}
    if (res.ok && json && json.success) {
      if (!quiet) toast.success(`Created in Money Slate (${json.invoice_number || json.po_number || "ok"})`);
      return true;
    }
    if (!quiet) toast.error(`Money Slate push failed: ${(json && json.error) || res.status}`);
    console.error("Money Slate push failed:", { status: res.status, body: json });
    return false;
  } catch (err) {
    if (!quiet) toast.error("Money Slate push failed (network).");
    console.error("Money Slate network error:", err);
    return false;
  }
}

export async function pushClientToMoneySlate(client: {
  id: string;
  company: string;
  orders_contact_name?: string | null;
  orders_email?: string | null;
  orders_phone?: string | null;
  street_address?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  billing_street?: string | null;
  billing_city?: string | null;
  billing_state?: string | null;
  billing_zip?: string | null;
  ap_contact_name?: string | null;
  ap_email?: string | null;
  ap_phone?: string | null;
  archived?: boolean | null;
}) {
  const ok = await pushToMoneySlate(
    {
      action: "create_customer",
      external_id: client.id,
      company_name: client.company,
      contact_name: client.orders_contact_name || null,
      contact_email: client.orders_email || null,
      contact_phone: client.orders_phone || null,
      billing_address: {
        street: client.billing_street || null,
        city: client.billing_city || null,
        state: client.billing_state || null,
        zip: client.billing_zip || null,
      },
      shipping_address: {
        street: client.street_address || null,
        city: client.city || null,
        state: client.state || null,
        zip: client.zip || null,
      },
      ap_contact: {
        name: client.ap_contact_name || null,
        email: client.ap_email || null,
        phone: client.ap_phone || null,
      },
      archived: client.archived === true,
    },
    { quiet: true },
  );
  // Success stays silent. A failure must be visible, because nothing else holds a copy.
  if (!ok) toast.error("Client saved here, but Money Slate did not update. Open the client and save it again.");
  return ok;
}

export interface MoneySlateStatus {
  /** false = Money Slate has nothing with this number */
  found: boolean;
  sent: boolean;
  /** when Money Slate emailed it, or null if it was marked sent by hand */
  sentAt: string | null;
  paid: boolean;
}

/** Asks Money Slate about one invoice or vendor PO. Throws when Money Slate cannot be reached. */
export async function getMoneySlateStatus(kind: "invoice" | "po", number: string): Promise<MoneySlateStatus> {
  const url = new URL("/api/invoice-status", MONEYSLATE_URL);
  url.searchParams.set(kind === "invoice" ? "invoice_number" : "po_number", number);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { headers: { "X-API-Key": MONEYSLATE_API_KEY }, signal: controller.signal });
    if (res.status === 404) return { found: false, sent: false, sentAt: null, paid: false };
    const json = await res.json();
    if (!res.ok || !json?.success) throw new Error(json?.error || `Money Slate answered ${res.status}`);
    return { found: true, sent: !!json.sent, sentAt: json.date_sent || null, paid: !!json.paid };
  } finally {
    clearTimeout(timeout);
  }
}

export function buildOrderDescription(order: {
  item_name: string;
  bottle_size?: string | null;
  material?: string | null;
  bottle_type?: string | null;
  num_colors?: number | null;
}) {
  const line1 = order.item_name;
  const detailParts = [order.bottle_size, order.material, order.bottle_type].filter(Boolean).join(" ");
  const colorPart = order.num_colors ? `${order.num_colors} color` : null;
  const line2Parts = [detailParts || null, colorPart].filter(Boolean).join(" - ");
  return line2Parts ? `${line1} ${line2Parts}` : line1;
}
