import { addDays, addMonths, format } from "date-fns";
import type { Email } from "@/lib/emailData";

type ReminderRow = { created_at: string | null; remind_on?: string | null };

export function getThreadReminder(rows: ReminderRow[]): string | null {
  let newest: ReminderRow | undefined;
  for (const row of rows) {
    if (!newest || new Date(row.created_at || 0).getTime() > new Date(newest.created_at || 0).getTime()) newest = row;
  }
  return newest?.remind_on || null;
}

export function isReminderDormant(remindOn: string | null, todayStr: string): boolean {
  return !!remindOn && remindOn > todayStr;
}

export function reminderOptions(now: Date) {
  return [
    { label: "In 1 week", date: format(addDays(now, 7), "yyyy-MM-dd") },
    { label: "In 2 weeks", date: format(addDays(now, 14), "yyyy-MM-dd") },
    { label: "In 1 month", date: format(addMonths(now, 1), "yyyy-MM-dd") },
    { label: "In 3 months", date: format(addMonths(now, 3), "yyyy-MM-dd") },
  ];
}

export async function setThreadReminder(email: Pick<Email, "id" | "thread_id">, remindOn: string | null): Promise<boolean> {
  try {
    const { supabase } = await import("@/integrations/supabase/client");
    const query = supabase.from("emails").update({
      remind_on: remindOn,
      remind_set_at: remindOn ? new Date().toISOString() : null,
    });
    const { error } = email.thread_id
      ? await query.eq("thread_id", email.thread_id)
      : await query.eq("id", email.id);
    return !error;
  } catch {
    return false;
  }
}