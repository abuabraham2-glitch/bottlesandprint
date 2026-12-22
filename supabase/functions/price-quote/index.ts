import { priceItems } from "../_shared/pricingEngine.ts";

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// POST { items: [...] } -> { engine_version, results: [...] }. Reads and writes no data.
Deno.serve(async (req) => {
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);
  try {
    return reply(priceItems(await req.json()));
  } catch (e) {
    return reply({ error: e instanceof Error ? e.message : "Bad request" }, 400);
  }
});
