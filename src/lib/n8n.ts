import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export type N8nLink =
  | "email-actions"
  | "regenerate-draft"
  | "thread-summary"
  | "generate-call-quote"
  | "quote-builder"
  | "download-attachment";

/** Calls an n8n link through the protected n8n-proxy function. Returns the plain Response, like fetch. */
export async function callN8n(link: N8nLink, body: unknown, signal?: AbortSignal): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Not signed in");
  return fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/n8n-proxy?link=${link}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    },
    body: JSON.stringify(body),
    signal,
  });
}

// Only these types open in a tab. Anything else downloads, so a web page sent by a stranger never runs inside this app.
const OPENS_IN_TAB = ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain"];

/** Opens (or downloads) a Gmail attachment. */
export async function openGmailAttachment(att: any): Promise<void> {
  const type = String(att.mimeType || "").split(";")[0].trim().toLowerCase();
  const inTab = OPENS_IN_TAB.includes(type);
  // The tab must open during the click, or the browser blocks it.
  const tab = inTab ? window.open("", "_blank") : null;
  if (tab) tab.opener = null;
  try {
    const res = await callN8n("download-attachment", {
      messageId: att.gmail_id,
      attachmentId: att.attachmentId,
      mimeType: att.mimeType || "application/octet-stream",
      filename: att.name || "attachment",
    });
    if (!res.ok) throw new Error(`Attachment failed (${res.status})`);
    const blob = new Blob([await res.arrayBuffer()], { type: inTab ? type : "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    if (tab) {
      tab.location.href = url;
    } else {
      const a = document.createElement("a");
      a.href = url;
      a.download = att.name || "attachment";
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch {
    tab?.close();
    toast.error("Could not open the attachment");
  }
}
