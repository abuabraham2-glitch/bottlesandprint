import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { FOLLOW_UP_WINDOW_DAYS, getDueFollowUps } from "@/lib/followUps";

export function useDueFollowUps() {
  return useQuery({
    queryKey: ["follow-ups-due"],
    staleTime: 60_000,
    queryFn: async () => {
      const since = new Date(Date.now() - FOLLOW_UP_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
      const { data: quoted, error: quotedError } = await supabase
        .from("emails")
        .select("id,from_email,from_name,subject,gmail_id,thread_id,quoted_at")
        .not("status", "in", "(deleted,spam)")
        .gte("quoted_at", since)
        .order("quoted_at", { ascending: false })
        .limit(500);
      if (quotedError) throw quotedError;
      if (quoted?.length === 500) throw new Error("Follow-up query hit its row limit");
      if (!quoted?.length) return [];

      const oldestQuotedAt = quoted[quoted.length - 1]?.quoted_at;
      if (!oldestQuotedAt) return [];
      const [inboundResult, recordsResult] = await Promise.all([
        supabase
          .from("emails")
          .select("from_email,created_at,gmail_id,status")
          .eq("direction", "inbound")
          .gte("created_at", oldestQuotedAt)
          .order("created_at", { ascending: false })
          .limit(1000),
        supabase
          .from("follow_ups")
          .select("email_id,follow_up_number,sent_at,cancelled")
          .in("email_id", quoted.map((email) => email.id)),
      ]);
      if (inboundResult.error) throw inboundResult.error;
      if (inboundResult.data?.length === 1000) throw new Error("Follow-up query hit its row limit");
      if (recordsResult.error) throw recordsResult.error;

      return getDueFollowUps(quoted, inboundResult.data || [], recordsResult.data || [], Date.now());
    },
  });
}