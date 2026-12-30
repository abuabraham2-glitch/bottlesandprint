import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

import { corsHeaders as cors } from "npm:@supabase/supabase-js@2/cors";

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const base64url = (data: Uint8Array) =>
  btoa(String.fromCharCode(...data)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);

  try {
    // Only a signed-in admin may get a calling token. The public key alone is not enough.
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!jwt) return reply({ error: "Not signed in" }, 401);
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false },
    });
    const { data: userData, error: userError } = await supabase.auth.getUser(jwt);
    if (userError || !userData?.user) return reply({ error: "Not signed in" }, 401);
    const { data: isAdmin, error: roleError } = await supabase.rpc("has_role", { _user_id: userData.user.id, _role: "admin" });
    if (roleError || isAdmin !== true) return reply({ error: "Not allowed" }, 403);

    const accountSid = Deno.env.get("TWILIO_ACCOUNT_SID");
    const keySid = Deno.env.get("TWILIO_API_KEY_SID");
    const keySecret = Deno.env.get("TWILIO_API_KEY_SECRET");
    const appSid = Deno.env.get("TWILIO_TWIML_APP_SID");
    if (!accountSid || !keySid || !keySecret || !appSid) return reply({ error: "Calling is not set up" }, 500);

    const now = Math.floor(Date.now() / 1000);
    const enc = new TextEncoder();
    const part = (o: unknown) => base64url(enc.encode(JSON.stringify(o)));
    const signingInput = part({ alg: "HS256", typ: "JWT", cty: "twilio-fpa;v=1" }) + "." + part({
      jti: `${keySid}-${now}`,
      iss: keySid,
      sub: accountSid,
      exp: now + 3600,
      grants: { identity: "abu", voice: { incoming: { allow: true }, outgoing: { application_sid: appSid } } },
    });
    const key = await crypto.subtle.importKey("raw", enc.encode(keySecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(signingInput)));
    return reply({ token: `${signingInput}.${base64url(signature)}` });
  } catch (e) {
    console.error("twilio-token failed:", e instanceof Error ? e.message : e);
    return reply({ error: "Could not create a calling token" }, 500);
  }
});
