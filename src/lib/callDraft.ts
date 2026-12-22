import type { Call } from "@/lib/emailData";

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi;

/** The caller's email: the saved field first, then any address in the summary. Never our own. */
export function getCallEmail(call: Pick<Call, "email" | "summary">): string {
  const saved = (call.email || "").trim();
  if (saved) return saved;
  const found = (call.summary || "").match(EMAIL_RE) || [];
  return found.find((e) => !e.toLowerCase().endsWith("@bottlesandprint.com")) || "";
}

/** Draft buttons show when we have an address, and on sales calls as before. */
export function canDraftFromCall(call: Pick<Call, "email" | "summary" | "category">): boolean {
  return !!getCallEmail(call) || (call.category?.startsWith("SALES") ?? false);
}

/** Body for the generate-call-quote webhook. wantsQuote picks the priced-quote path. */
export function buildCallDraftPayload(call: Call, wantsQuote: boolean) {
  return {
    call_id: call.id,
    caller_name: call.caller_name,
    company_name: call.company_name,
    email: getCallEmail(call),
    phone_number: call.phone_number,
    call_reason: call.call_reason || call.summary,
    quote_details:
      call.quote_details && typeof call.quote_details === "object"
        ? JSON.stringify(call.quote_details)
        : call.quote_details,
    summary: call.summary,
    has_quote_request: wantsQuote,
    action_items: JSON.stringify(call.action_items ?? []),
  };
}
