import { supabase } from "@/integrations/supabase/client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";

const WEBHOOK_URL = "https://bottlesandprint.app.n8n.cloud/webhook/email-actions";

export interface Email {
  id: string;
  gmail_id: string | null;
  thread_id: string | null;
  from_email: string | null;
  from_name: string | null;
  subject: string | null;
  body: string | null;
  category: string | null;
  tier: string | null;
  status: string | null;
  draft_response: string | null;
  quote_data: any;
  client_id: string | null;
  acknowledged: boolean | null;
  created_at: string | null;
  resolved_at: string | null;
  auto_sent_at: string | null;
  holding_sent_at: string | null;
  attachments: any[] | null;
  to_email_all: string | null;
  cc_emails: string | null;
  to_recipients: string | null;
  cc_recipients: string | null;
  incoming_summary: string | null;
  is_read: boolean | null;
  is_urgent: boolean | null;
  label: string | null;
  quoted_at: string | null;
  deleted_at: string | null;
  bucket: string | null;
  bucket_set_by: string | null;
  remind_on: string | null;
  remind_set_at: string | null;
}
export interface Call {
  id: string;
  caller_name: string | null;
  company_name: string | null;
  phone_number: string | null;
  email: string | null;
  call_reason: string | null;
  category: string | null;
  has_quote_request: boolean | null;
  quote_details: any;
  summary: string | null;
  status: string | null;
  is_urgent: boolean | null;
  is_existing_client: boolean | null;
  draft_response: string | null;
  transcript: string | null;
  action_items: any[] | null;
  created_at: string | null;
  resolved_at: string | null;
  is_read: boolean | null;
  is_actionable: boolean | null;
}

export interface FollowUp {
  id: string;
  email_id: string | null;
  client_email: string | null;
  client_name: string | null;
  subject: string | null;
  follow_up_number: number | null;
  scheduled_for: string | null;
  sent: boolean | null;
  cancelled: boolean | null;
  created_at: string | null;
  sent_at: string | null;
}

// Email hooks
export function useEmails(filter?: { status?: string; category?: string }) {
  return useQuery({
    queryKey: ["emails", filter],
    queryFn: async () => {
      let query = supabase.from("emails").select("*").order("created_at", { ascending: false });
      if (filter?.status) query = query.eq("status", filter.status);
      if (filter?.category) query = query.eq("category", filter.category);
      const { data, error } = await query;
      if (error) throw error;
      return data as unknown as Email[];
    },
  });
}

export function useActionNeededEmails() {
  return useQuery({
    queryKey: ["emails", "action_needed"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("emails")
        .select("*")
        .or("status.eq.needs_response,and(status.eq.pending,tier.eq.TIER_2)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as unknown as Email[];
    },
  });
}

export function useAutoHandledEmails() {
  return useQuery({
    queryKey: ["emails", "auto_handled"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("emails")
        .select("*")
        .eq("status", "auto_sent")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as unknown as Email[];
    },
  });
}

export function useAllEmails() {
  return useQuery({
    queryKey: ["emails", "active"],
    queryFn: async () => {
      const ACTIVE = ["pending", "needs_response", "waiting", "approved_sent"];

      const { data: activeRows, error: e1 } = await supabase
        .from("emails")
        .select("*")
        .in("status", ACTIVE)
        .order("created_at", { ascending: false });
      if (e1) throw e1;

      const threadIds = Array.from(
        new Set((activeRows || []).map((r: any) => r.thread_id).filter(Boolean))
      ) as string[];

      let threadRows: any[] = [];
      const CHUNK = 100;
      for (let i = 0; i < threadIds.length; i += CHUNK) {
        const { data, error } = await supabase
          .from("emails")
          .select("*")
          .in("thread_id", threadIds.slice(i, i + CHUNK));
        if (error) throw error;
        threadRows = threadRows.concat(data || []);
      }

      const byId = new Map<string, any>();
      for (const r of [...(activeRows || []), ...threadRows]) byId.set(r.id, r);
      return Array.from(byId.values()).sort(
        (a, b) =>
          new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
      ) as unknown as Email[];
    },
  });
}

export function useArchivedEmails(enabled: boolean) {
  return useQuery({
    queryKey: ["emails", "archived"],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("emails")
        .select("*")
        .in("status", ["archived", "resolved"])
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as unknown as Email[];
    },
  });
}

export function useSpamEmails() {
  return useQuery({
    queryKey: ["emails", "spam"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("emails")
        .select("*")
        .or("status.eq.spam,category.eq.SPAM,tier.eq.SPAM")
        .neq("status", "deleted")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as unknown as Email[];
    },
  });
}

export function useUpdateEmail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<Email> & { id: string }) => {
      const { data, error } = await supabase.from("emails").update(updates).eq("id", id).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["emails"] }),
  });
}

export function useCreateEmail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (email: Partial<Email>) => {
      const { data, error } = await supabase.from("emails").insert(email as any).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["emails"] }),
  });
}

// Calls hooks
export function useCalls(filter?: { eq?: string; neq?: string }) {
  return useQuery({
    queryKey: ["calls", filter],
    queryFn: async () => {
      let query = supabase.from("calls").select("*").order("created_at", { ascending: false });

      if (filter?.eq) {
        query = query.eq("status", filter.eq);
      } else if (filter?.neq) {
        query = query.neq("status", filter.neq).neq("status", "archived");
      } else {
        query = query.neq("status", "archived");
      }

      const { data, error } = await query;
      if (error) throw error;
      return data as unknown as Call[];
    },
  });
}

export function useUpdateCall() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<Call> & { id: string }) => {
      const { data, error } = await supabase.from("calls").update(updates).eq("id", id).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["calls"] }),
  });
}

// Follow-ups hooks
export function useFollowUps() {
  return useQuery({
    queryKey: ["follow_ups"],
    queryFn: async () => {
      const { data, error } = await supabase.from("follow_ups").select("*").order("scheduled_for", { ascending: true });
      if (error) throw error;
      return data as unknown as FollowUp[];
    },
  });
}

export function useCreateFollowUps() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (followUps: Partial<FollowUp>[]) => {
      const { data, error } = await supabase.from("follow_ups").insert(followUps as any).select();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["follow_ups"] }),
  });
}

// Triage feedback
export function useCreateTriageFeedback() {
  return useMutation({
    mutationFn: async (fb: { email_id: string; feedback_type: string; notes?: string }) => {
      const { data, error } = await supabase.from("triage_feedback").insert(fb as any).select().single();
      if (error) throw error;
      return data;
    },
  });
}

// Webhook helpers
export async function sendEmailViaWebhook(params: {
  to_email: string;
  subject: string;
  draft: string;
  gmail_id?: string;
  email_id?: string;
  order_id?: string;
  cc?: string;
  bcc?: string;
  attachments?: { filename: string; mimeType: string; data: string }[];
  original_draft?: string;
}) {
  const { original_draft, ...rest } = params;
  const hasRealGmailId = params.gmail_id && !params.gmail_id.startsWith("manual-");
  const action = hasRealGmailId ? "send_email" : "send_new";
  const body: any = { action, ...rest, attachments: params.attachments ?? [] };
  // Only include original_draft for send_email actions (not send_new)
  if (original_draft) body.original_draft = original_draft;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30000);
  let response: Response;
  try {
    response = await fetch(WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new Error("Send not confirmed — check Gmail Sent before retrying");
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
  if (!response.ok) throw new Error("Failed to send email");
  const parsed = await response.json();
  if (action === "send_email" || action === "send_new") {
    const gmailMessageId = parsed?.gmail_message_id;
    if (!gmailMessageId) {
      throw new Error("Send not confirmed — check Gmail Sent before retrying");
    }
  }
  return parsed;
}

export async function sendStageEmail(params: {
  to_email: string;
  to_name: string;
  subject: string;
  body_html: string;
  order_id: string;
  category: string;
}) {
  // Send via webhook
  await sendEmailViaWebhook({
    to_email: params.to_email,
    subject: params.subject,
    draft: params.body_html,
    order_id: params.order_id,
  });

  // Log in emails table
  await supabase.from("emails").insert({
    from_email: "abu@bottlesandprint.com",
    from_name: "Abu",
    to_recipients: params.to_email,
    subject: params.subject,
    body: params.body_html,
    category: params.category,
    status: "approved_sent",
    approved_sent_at: new Date().toISOString(),
    direction: "outbound",
  } as any);
}

// Dashboard counts
export function useInboxCounts() {
  return useQuery({
    queryKey: ["inbox_counts"],
    queryFn: async () => {
      // activeInbox = thread-collapsed count for the "Needs My Reply" tab.
      // Must stay in sync with the needsReplyEmails memo in src/pages/Inbox.tsx.
      // We need to fetch 'waiting' rows too, so a thread with any sibling in
      // 'waiting' is excluded from the count.
      const { data: inboxRows } = await supabase
        .from("emails")
        .select("status, thread_id, direction, is_read, created_at, remind_on")
        .in("status", ["pending", "needs_response", "waiting"]);

      /* activeInbox must see EACH candidate thread in full so the latest
         row per thread is judged correctly (an outbound approved_sent/
         archived/resolved reply can make a thread "waiting"). The fetch
         above only returns pending/needs_response/waiting rows, so we
         re-fetch ALL rows for the candidate thread_ids and count on those.
         inboxHasUnread below still uses inboxRows (outbound excluded via
         candidateRows), so it is unaffected. */
      const candidateThreadIds = Array.from(
        new Set(
          (inboxRows || [])
            .filter((r: any) => r.status === "pending" || r.status === "needs_response")
            .map((r: any) => r.thread_id)
            .filter((id: any) => id)
        )
      ) as string[];

      /* Step 4: threads whose reminder is due also count (a sent message with a
         reminder date of today or earlier returns to Needs My Reply). Their rows
         are not pending/needs_response, so fetch them separately, then re-fetch
         every row of those threads so the NEWEST row is judged correctly. */
      const todayStr = format(new Date(), "yyyy-MM-dd");
      const { data: dueRows } = await supabase
        .from("emails")
        .select("id, status, thread_id, direction, created_at, remind_on")
        .not("remind_on", "is", null)
        .lte("remind_on", todayStr);
      const dueThreadIds = Array.from(
        new Set((dueRows || []).map((r: any) => r.thread_id).filter((id: any) => id))
      ) as string[];
      const countThreadIds = Array.from(new Set([...candidateThreadIds, ...dueThreadIds]));

      const { countNeedsReplyThreads } = await import("@/lib/emailHelpers");
      let countRows: any[] = (dueRows || []).filter((r: any) => !r.thread_id);
      if (countThreadIds.length > 0) {
        const { data: fullThreadRows } = await supabase
          .from("emails")
          .select("id, status, thread_id, direction, created_at, remind_on")
          .in("thread_id", countThreadIds);
        countRows = countRows.concat(fullThreadRows || []);
      }
      const activeInbox = countRows.length > 0 ? countNeedsReplyThreads(countRows as any, todayStr) : 0;

      // inboxHasUnread = true if any thread's LATEST INBOUND row in pending/needs_response
      // is is_read = false. Inbound-only, to match the per-row amber unread dot on the Inbox page
      // (outbound/sent messages never count as unread).
      const candidateRows = (inboxRows || []).filter(
        (r: any) =>
          (r.status === "pending" || r.status === "needs_response") &&
          r.direction !== "outbound"
      );
      const latestByThread = new Map<string, any>();
      for (const row of candidateRows) {
        const existing = latestByThread.get(row.thread_id);
        if (!existing || new Date(row.created_at).getTime() > new Date(existing.created_at).getTime()) {
          latestByThread.set(row.thread_id, row);
        }
      }
      const inboxHasUnread = Array.from(latestByThread.values()).some(
        (r: any) => r.is_read === false
      );

      const { count: newCalls } = await supabase
        .from("calls")
        .select("*", { count: "exact", head: true })
        .eq("status", "pending");

      // callsHasUnread = true if any pending Inbound call is unread.
      const { count: callsUnreadCount } = await supabase
        .from("calls")
        .select("*", { count: "exact", head: true })
        .eq("status", "pending")
        .eq("is_read", false);
      const callsHasUnread = (callsUnreadCount || 0) > 0;

      const { count: trashCount } = await supabase
        .from("emails")
        .select("*", { count: "exact", head: true })
        .eq("status", "deleted");

      return {
        activeInbox: activeInbox || 0,
        newCalls: newCalls || 0,
        trashCount: trashCount || 0,
        inboxHasUnread,
        callsHasUnread,
      };
    },
  });
}

// Stage email templates
export function getCompletedStageEmail(clientName: string) {
  return {
    subject: "Your Order is Complete – Invoice & ACH Details",
    body: `Hi ${clientName},<br><br>Just wanted to let you know that your order is complete. I sent the invoice over. We kindly request that you submit payment via ACH. Here are our ACH details:<br><br><strong>Bank:</strong> Thread Bank<br><strong>Account Name:</strong> Container and Deco Solutions<br><strong>Account #:</strong> 200000014846<br><strong>Routing #:</strong> 064209588<br><br>Please let us know when you initiate the ACH transfer so we can keep an eye out for it.<br><br>Best regards,<br>Abu<br>Bottles & Print`,
  };
}

export function getShipStageEmail(clientName: string, paid: boolean = true) {
  if (paid) {
    return {
      subject: "Payment Received – Arrange Pickup/Shipping",
      body: `Hi ${clientName},<br><br>Payment has been received — thank you. Please go ahead and arrange for pickup/shipping. Please send over any BOLs that we may need for the driver.<br><br>Best regards,<br>Abu<br>Bottles & Print`,
    };
  }
  return {
    subject: "Your Order is Ready – Arrange Pickup/Shipping",
    body: `Hi ${clientName},<br><br>Your order is complete and ready to go. Please go ahead and arrange for pickup/shipping, and send over any BOLs that we may need for the driver.<br><br>Best regards,<br>Abu<br>Bottles & Print`,
  };
}
