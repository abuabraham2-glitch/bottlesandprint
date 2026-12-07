import { supabase } from "@/integrations/supabase/client";
import { sendEmailViaWebhook } from "@/lib/emailData";
import { followUpSubject, followUpTextToHtml, type DueFollowUp } from "@/lib/followUps";

export async function sendFollowUp(item: DueFollowUp, text: string) {
  const html = followUpTextToHtml(text);
  const subject = followUpSubject(item.email.subject);
  const result = await sendEmailViaWebhook({
    to_email: item.email.from_email!, subject, draft: html,
    gmail_id: item.email.gmail_id!, attachments: [],
  });
  const sentAt = new Date().toISOString();
  const record = {
    email_id: item.email.id, follow_up_number: item.touch,
    client_email: item.email.from_email, client_name: item.email.from_name,
    subject, sent: true, sent_at: sentAt, cancelled: false,
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { error } = await supabase.from("follow_ups").insert(record);
      if (error) throw error;
      break;
    } catch (error) {
      if (attempt === 1) {
        throw new Error(`SENT_NOT_RECORDED: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  try {
    const { error } = await supabase.from("emails").insert({
      thread_id: item.email.thread_id, gmail_id: result?.gmail_message_id ?? null,
      from_name: "Abu Mathew Abraham", from_email: "abu@bottlesandprint.com",
      to_recipients: item.email.from_email, subject, body: html, draft_response: html,
      category: "SALES", direction: "outbound", status: "approved_sent",
      approved_sent_at: sentAt, created_at: sentAt,
    } as any);
    if (error) throw error;
  } catch (error) {
    console.error("Follow-up sent, but outbound email history could not be saved", error);
  }
}

export async function skipFollowUp(item: DueFollowUp) {
  const { error } = await supabase.from("follow_ups").insert({
    email_id: item.email.id, follow_up_number: item.touch,
    client_email: item.email.from_email, client_name: item.email.from_name,
    subject: item.email.subject, sent: false, sent_at: null, cancelled: true,
  });
  if (error) throw error;
}