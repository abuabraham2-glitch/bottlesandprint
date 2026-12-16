import { useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { format, parseISO, startOfDay } from "date-fns";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { reminderOptions, setThreadReminder } from "@/lib/reminders";
import type { Email } from "@/lib/emailData";
import type { QueryClient } from "@tanstack/react-query";

/**
 * After a non-quote send, offer a one-tap "remind me" toast:
 * "1 week" sets it immediately; "Pick a date" opens a calendar (and freezes the
 * 6s auto-dismiss while open); ignoring it or "No thanks" does nothing.
 *
 * Write the reminder date so the thread reads correctly.
 * Threaded reply: one write keyed on thread_id covers the whole thread.
 * Standalone reply (no thread_id): the just-sent row is separate, so it also
 * needs the date — mirrors the pre-toast at-send behavior.
 * Returns true only if every needed write succeeded.
 */
export async function applyRemindAfterSend(
  email: Pick<Email, "id" | "thread_id">,
  sentRow: Pick<Email, "id" | "thread_id"> | null,
  remindOn: string,
): Promise<boolean> {
  const okMain = await setThreadReminder(email, remindOn);
  const okReply = email.thread_id || !sentRow ? true : await setThreadReminder(sentRow, remindOn);
  return okMain && okReply;
}

export function promptRemindAfterSend(
  email: Email,
  sentRow: Pick<Email, "id" | "thread_id"> | null,
  queryClient: QueryClient,
) {
  const applyReminder = async (remindOn: string) => {
    if (await applyRemindAfterSend(email, sentRow, remindOn)) {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["emails"] }),
        queryClient.invalidateQueries({ queryKey: ["inbox_counts"] }),
        queryClient.invalidateQueries({ queryKey: ["thread-messages", email.thread_id] }),
      ]);
      toast.success(`Reminder set — ${format(parseISO(remindOn), "MMM d")}`);
    } else {
      toast.error("Couldn't set the reminder — you can snooze it from Archive.");
    }
  };

  toast.custom(
    (id) => <RemindToast toastId={id} onApply={applyReminder} />,
    { duration: 6000 },
  );
}

function RemindToast({ toastId, onApply }: { toastId: string | number; onApply: (remindOn: string) => void }) {
  const [calOpen, setCalOpen] = useState(false);
  const now = new Date();
  const quick = reminderOptions(now)[0]; // "In 1 week"

  const pick = (remindOn: string) => {
    onApply(remindOn);
    toast.dismiss(toastId);
  };

  // Rendered on the page itself: inside the toast, "fixed" is measured from the toast, not the screen.
  return createPortal(
    <div
      className="fixed left-1/2 top-1/2 z-[9999] flex w-[460px] max-w-[92vw] -translate-x-1/2 -translate-y-1/2 flex-nowrap items-center gap-3 overflow-hidden rounded-xl bg-[#2b2824] px-4 py-3 text-[#fdfbf6] shadow-2xl"
      role="dialog"
    >
      <span className="whitespace-nowrap text-sm font-semibold">Remind you to follow up?</span>
      <div className="ml-auto flex flex-nowrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => pick(quick.date)}
          className="whitespace-nowrap rounded-lg bg-[#45413a] px-3 py-2 text-[13px] font-bold hover:bg-[#565149]"
        >
          1 week
        </button>
        <Popover
          open={calOpen}
          onOpenChange={(open) => {
            setCalOpen(open);
            if (open) toast.custom((id) => <RemindToast toastId={id} onApply={onApply} />, { id: toastId, duration: Infinity });
          }}
        >
          <PopoverTrigger asChild>
            <button
              type="button"
              className="whitespace-nowrap rounded-lg bg-[#45413a] px-3 py-2 text-[13px] font-bold hover:bg-[#565149]"
            >
              Pick a date
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-auto p-0">
            <Calendar
              mode="single"
              disabled={{ before: startOfDay(now) }}
              initialFocus
              onSelect={(date) => {
                if (date) pick(format(date, "yyyy-MM-dd"));
              }}
            />
          </PopoverContent>
        </Popover>
        <button
          type="button"
          onClick={() => toast.dismiss(toastId)}
          className="whitespace-nowrap rounded-lg px-3 py-2 text-[13px] font-bold text-[#c9c3b8] hover:text-[#fdfbf6]"
        >
          No thanks
        </button>
      </div>
    </div>,
    document.body,
  );
}
