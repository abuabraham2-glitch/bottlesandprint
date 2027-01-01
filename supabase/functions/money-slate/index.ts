import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

// The only things the app may ask Money Slate to do.
const ACTIONS = ["create_customer", "create_invoice", "create_vendor_po"];
const MONEYSLATE = "https://moneyslate.lovable.app/api/";

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const fail = (error: string, status: number) => reply({ success: false, error }, status);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return fail("Use POST", 405);

  try {
    // Only a signed-in admin gets through. The public key alone is not enough.
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!jwt) return fail("Not signed in", 401);
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false },
    });
    const { data: userData, error: userError } = await supabase.auth.getUser(jwt);
    if (userError || !userData?.user) return fail("Not signed in", 401);
    const { data: isAdmin, error: roleError } = await supabase.rpc("has_role", { _user_id: userData.user.id, _role: "admin" });
    if (roleError || isAdmin !== true) return fail("Not allowed", 403);

    const key = Deno.env.get("MONEYSLATE_API_KEY")?.trim();
    if (!key) return fail("MONEYSLATE_API_KEY is not set", 500);

    let body: any;
    try {
      body = await req.json();
    } catch {
      return fail("Invalid request", 400);
    }

    let target: URL;
    let init: RequestInit;
    if (body?.action === "status") {
      target = new URL("invoice-status", MONEYSLATE);
      if (body.invoice_number) target.searchParams.set("invoice_number", String(body.invoice_number));
      else if (body.po_number) target.searchParams.set("po_number", String(body.po_number));
      else return fail("An invoice or PO number is required", 400);
      init = { method: "GET", headers: { "X-API-Key": key } };
    } else if (ACTIONS.includes(body?.action)) {
      target = new URL("command-center", MONEYSLATE);
      init = {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-API-Key": key },
        body: JSON.stringify(body),
      };
    } else {
      return fail("Unknown action", 400);
    }

    // Sent once and never retried, so an invoice or PO cannot be created twice.
    const res = await fetch(target, init);
    if (res.status === 401 || res.status === 403) return fail("Money Slate refused the key", 502);
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      return fail(`Money Slate gave an unreadable answer (${res.status})`, 502);
    }
    return reply(json, res.status);
  } catch (e) {
    console.error("money-slate failed:", e instanceof Error ? e.message : e);
    return fail("Could not reach Money Slate", 502);
  }
});
