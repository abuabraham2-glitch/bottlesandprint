import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

// The only n8n links this function may reach, and how n8n expects each to be called.
const LINKS: Record<string, "GET" | "POST"> = {
  "email-actions": "POST",
  "regenerate-draft": "POST",
  "thread-summary": "POST",
  "generate-call-quote": "POST",
  "quote-builder": "POST",
  "download-attachment": "GET",
};
const N8N_BASE = "https://bottlesandprint.app.n8n.cloud/webhook/";

const cors = { ...corsHeaders, "Access-Control-Expose-Headers": "content-type" };
const fail = (error: string, status: number) =>
  new Response(JSON.stringify({ error }), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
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

    const link = new URL(req.url).searchParams.get("link") ?? "";
    const method = Object.hasOwn(LINKS, link) ? LINKS[link] : undefined;
    if (!method) return fail("Unknown link", 404);

    const key = Deno.env.get("N8N_WEBHOOK_KEY");
    if (!key) return fail("N8N_WEBHOOK_KEY is not set", 500);

    const target = new URL(N8N_BASE + link);
    const headers: Record<string, string> = { "X-BP-Key": key };
    let body: string | undefined;
    if (method === "GET") {
      for (const [k, v] of Object.entries(await req.json())) target.searchParams.set(k, String(v ?? ""));
    } else {
      headers["Content-Type"] = "application/json";
      body = await req.text();
    }

    // Sent once and never retried, so an email cannot go out twice.
    const res = await fetch(target, { method, headers, body });
    if (res.status === 401 || res.status === 403) return fail("n8n refused the key", 502);
    return new Response(res.body, {
      status: res.status,
      headers: { ...cors, "Content-Type": res.headers.get("Content-Type") ?? "application/json" },
    });
  } catch (e) {
    console.error("n8n-proxy failed:", e instanceof Error ? e.message : e);
    return fail("Could not reach n8n", 502);
  }
});
