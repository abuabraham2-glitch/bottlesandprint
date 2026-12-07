import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { followUpSubject, type DueFollowUp } from "@/lib/followUps";
import { sendFollowUp, skipFollowUp } from "@/lib/followUpActions";

// Keep uncertain sends hidden even when the user leaves and returns to this list.
const sessionHiddenKeys = new Set<string>();
const itemKey = (item: DueFollowUp) => `${item.email.id}-${item.touch}`;

export function FollowUpList({ items }: { items: DueFollowUp[] }) {
  const queryClient = useQueryClient();
  const [hiddenKeys, setHiddenKeys] = useState(() => new Set(sessionHiddenKeys));
  const [busyKeys, setBusyKeys] = useState(new Set<string>());
  const busyRef = useRef(new Set<string>());
  const [editingKeys, setEditingKeys] = useState(new Set<string>());
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sendingAll, setSendingAll] = useState(false);
  const sendingAllRef = useRef(false);
  const visibleItems = items.filter((item) => !hiddenKeys.has(itemKey(item)));

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ["follow-ups-due"] });
    await queryClient.invalidateQueries({ queryKey: ["emails"] });
  };
  const showError = (error: unknown, item: DueFollowUp) => {
    const message = error instanceof Error ? error.message :
      (error as { message?: string })?.message || "Failed to process follow-up";
    if (message.startsWith("SENT_NOT_RECORDED")) {
      const key = itemKey(item);
      sessionHiddenKeys.add(key);
      setHiddenKeys((previous) => new Set(previous).add(key));
      toast.error("Sent, but not recorded — do NOT send this one again", { duration: 15000 });
    } else {
      toast.error(message);
    }
  };
  const runAction = async (item: DueFollowUp, action: "send" | "skip", text: string) => {
    if (action === "send" && !text.trim()) {
      toast.error("The message is empty");
      return false;
    }
    const key = itemKey(item);
    if (busyRef.current.has(key) || sessionHiddenKeys.has(key)) return false;
    busyRef.current.add(key);
    setBusyKeys(new Set(busyRef.current));
    try {
      if (action === "send") await sendFollowUp(item, text);
      else await skipFollowUp(item);
      sessionHiddenKeys.add(key);
      setHiddenKeys((previous) => new Set(previous).add(key));
      await invalidate();
      toast.success(action === "send"
        ? `Follow-up sent to ${item.email.from_name?.trim() || item.email.from_email}` : "Skipped");
      setEditingKeys((previous) => {
        const next = new Set(previous);
        next.delete(key);
        return next;
      });
      return true;
    } catch (error) {
      showError(error, item);
      return false;
    } finally {
      busyRef.current.delete(key);
      setBusyKeys(new Set(busyRef.current));
    }
  };
  const sendAll = async () => {
    if (sendingAllRef.current || busyRef.current.size > 0) return;
    sendingAllRef.current = true;
    setSendingAll(true);
    const batch = [...visibleItems];
    let sent = 0;
    try {
      for (const item of batch) {
        if (!await runAction(item, "send", item.text)) break;
        sent++;
      }
      toast.info(`Sent ${sent} of ${batch.length}`);
    } finally {
      sendingAllRef.current = false;
      setSendingAll(false);
    }
  };

  return (
    <div className="space-y-2 font-sans">
      {visibleItems.length >= 2 && (
        <Button disabled={sendingAll || busyKeys.size > 0} onClick={() => setConfirmOpen(true)}>
          Send all ({visibleItems.length})
        </Button>
      )}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="font-sans">
          <AlertDialogHeader>
            <AlertDialogTitle>Send {visibleItems.length} follow-ups now?</AlertDialogTitle>
            <AlertDialogDescription>Follow-ups will be sent one at a time, stopping if an error occurs.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void sendAll()}>Send all</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {visibleItems.map((item) => {
        const { email, touch, daysSince } = item;
        const key = itemKey(item);
        const busy = busyKeys.has(key);
        const disabled = busy || sendingAll;
        const editing = editingKeys.has(key);
        return (
          <div key={key} className="rounded-lg border border-border bg-card p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:justify-between gap-3">
              <div className="min-w-0">
                <p className="font-sans text-sm font-bold break-words">{email.from_name?.trim() || email.from_email}</p>
                <p className="mt-1 font-sans text-sm text-muted-foreground break-words">{email.subject}</p>
              </div>
              <div className="shrink-0 sm:text-right font-sans text-xs">
                <p>Follow-up {touch}</p>
                <p className="mt-1 text-muted-foreground">
                  quote sent {email.quoted_at ? format(new Date(email.quoted_at), "MMM d") : ""} · {daysSince} days ago
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={disabled} onClick={() => void runAction(item, "send", item.text)}>{busy ? "Sending…" : "Send"}</Button>
              <Button size="sm" variant="outline" disabled={disabled} onClick={() => {
                setDrafts((previous) => ({ ...previous, [key]: previous[key] ?? item.text }));
                setEditingKeys((previous) => {
                  const next = new Set(previous);
                  if (next.has(key)) next.delete(key); else next.add(key);
                  return next;
                });
              }}>Read &amp; edit</Button>
              <Button size="sm" variant="outline" disabled={disabled} onClick={() => void runAction(item, "skip", item.text)}>Skip</Button>
            </div>
            {editing && (
              <div className="space-y-3 border-t border-border pt-3 text-sm">
                <p className="break-words">To: {email.from_email}</p>
                <p className="break-words">Subject: {followUpSubject(email.subject)}</p>
                <textarea rows={8} aria-label={`Follow-up text for ${email.from_name?.trim() || email.from_email}`}
                  name={`follow-up-draft-${key}`} autoComplete="new-password" data-lpignore="true" data-1p-ignore="true"
                  className="w-full rounded-lg border border-input bg-background p-3 text-sm" disabled={disabled}
                  value={drafts[key] ?? item.text} onChange={(event) => setDrafts((previous) => ({ ...previous, [key]: event.target.value }))} />
                <div className="flex gap-2">
                  <Button size="sm" disabled={disabled || !(drafts[key] ?? item.text).trim()} onClick={() => void runAction(item, "send", drafts[key] ?? item.text)}>{busy ? "Sending…" : "Send"}</Button>
                  <Button size="sm" variant="outline" disabled={disabled} onClick={() => setEditingKeys((previous) => {
                    const next = new Set(previous);
                    next.delete(key);
                    return next;
                  })}>Cancel</Button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}