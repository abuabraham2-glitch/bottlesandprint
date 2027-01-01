// Money Slate is the only accounting system. QuickBooks was removed in December 2026.
// The file keeps its old name so existing imports still work.
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

/** Every Money Slate call goes through the protected money-slate function, which holds the key. */
async function callMoneySlate(body: Record<string, any>, timeoutMs: number): Promise<{ res: Response; json: any }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Not signed in");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/money-slate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    let json: any = null;
    try {
      json = await res.json();
    } catch {}
    return { res, json };
  } finally {
    clearTimeout(timeout);
  }
}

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

export interface PushResult {
  /** the invoice or PO number Money Slate gave it. null for a client save. */
  number: string | null;
  /** true = an earlier click already made this one, so no second one was made */
  existing: boolean;
}

/** Sends one thing to Money Slate. Returns null when Money Slate did not confirm it. */
export async function pushToMoneySlate(
  payload: Record<string, any>,
  opts?: { quiet?: boolean },
): Promise<PushResult | null> {
  const quiet = opts?.quiet === true;
  try {
    const { res, json } = await callMoneySlate(payload, 15000);
    if (res.ok && json && json.success) {
      const number = json.invoice_number || json.po_number || null;
      const existing = json.existing === true;
      if (!quiet && existing) {
        toast.warning(
          `Money Slate already had this one (${number}), so no second one was made. Check its lines if the order changed since.`,
          { duration: 12000 },
        );
      } else if (!quiet) {
        toast.success(`Created in Money Slate (${number || "ok"})`);
      }
      return { number: number === null ? null : String(number), existing };
    }
    if (!quiet) toast.error(`Money Slate push failed: ${(json && json.error) || res.status}`);
    console.error("Money Slate push failed:", { status: res.status, body: json });
    return null;
  } catch (err) {
    if (!quiet) toast.error("Money Slate push failed (network).");
    console.error("Money Slate network error:", err);
    return null;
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
  const saved = await pushToMoneySlate(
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
  if (!saved) toast.error("Client saved here, but Money Slate did not update. Open the client and save it again.");
  return saved !== null;
}

export interface MoneySlateStatus {
  /** false = Money Slate has nothing with this number */
  found: boolean;
  sent: boolean;
  /** when Money Slate emailed it, or null if it was marked sent by hand */
  sentAt: string | null;
  paid: boolean;
  /** Money Slate's own word for it, such as "draft" or "sent" */
  status: string | null;
}

/** Asks Money Slate about one invoice or vendor PO. Throws when Money Slate cannot be reached. */
export async function getMoneySlateStatus(kind: "invoice" | "po", number: string): Promise<MoneySlateStatus> {
  const { res, json } = await callMoneySlate(
    { action: "status", [kind === "invoice" ? "invoice_number" : "po_number"]: number },
    12000,
  );
  // success === false means Money Slate itself answered. Any other 404 is a broken connection.
  if (res.status === 404 && json?.success === false) {
    return { found: false, sent: false, sentAt: null, paid: false, status: null };
  }
  if (!res.ok || !json?.success) throw new Error(json?.error || `Money Slate answered ${res.status}`);
  return {
    found: true,
    sent: !!json.sent,
    sentAt: json.date_sent || null,
    paid: !!json.paid,
    status: json.status || null,
  };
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
