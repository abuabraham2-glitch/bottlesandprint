import { useEffect, useState } from "react";
import { format } from "date-fns";
import { BUCKETS, type BucketKey } from "@/lib/buckets";
import { formatWait } from "@/lib/flags";
import { FOLLOW_UP_LABEL } from "@/lib/flags";
import { askCutoff, canWait, leftToday, newSinceMorning, startWith, waitUntilLabel, type AskThread } from "@/lib/askBox";

type Question = "left" | "start" | "new" | "wait";

interface AskBoxProps {
  threads: AskThread[];
  followUpsToApprove: number;
  now: Date;
  onOpen: (id: string) => void;
  onGoBucket: (key: BucketKey | "FOLLOWUPS") => void;
  /** Tells the page when an answer is showing, so it can hide the older summary. */
  onOpenChange?: (open: boolean) => void;
}

const bucketLabel = (key: BucketKey) => BUCKETS.find((b) => b.key === key)?.label ?? key;
const MAX_ROWS = 10;

export function AskBox({ threads, followUpsToApprove, now, onOpen, onGoBucket, onOpenChange }: AskBoxProps) {
  const [open, setOpen] = useState<Question | null>(null);
  useEffect(() => {
    onOpenChange?.(open !== null);
  }, [open]);
  useEffect(() => () => onOpenChange?.(false), []);
  const questions: { key: Question; label: string }[] = [
    { key: "left", label: "What's left today?" },
    { key: "start", label: "What should I start with?" },
    { key: "new", label: "Anything new since this morning?" },
    { key: "wait", label: `What can wait until ${waitUntilLabel(now)}?` },
  ];

  const row = (t: AskThread, reason: string) => (
    <button
      key={t.id}
      type="button"
      onClick={() => onOpen(t.id)}
      className="flex min-h-[56px] w-full items-center gap-3 rounded-xl border px-4 py-2 text-left hover:bg-muted/40"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{t.name}</span>
        <span className="block truncate text-xs text-muted-foreground">{t.subject}</span>
      </span>
      <span className="shrink-0 text-right text-xs text-muted-foreground">
        <span className="block">{bucketLabel(t.bucket)}</span>
        <span className={`block ${t.red ? "text-destructive" : ""}`}>{reason}</span>
      </span>
    </button>
  );
  const waitingReason = (t: AskThread) => (t.followUp ? FOLLOW_UP_LABEL : `Waiting ${formatWait(t.waitHours)}`);
  const list = (items: AskThread[], reason: (t: AskThread) => string) => (
    <div className="space-y-2">
      {items.slice(0, MAX_ROWS).map((t) => row(t, reason(t)))}
      {items.length > MAX_ROWS && (
        <p className="pt-1 text-xs text-muted-foreground">and {items.length - MAX_ROWS} more in Needs My Reply</p>
      )}
    </div>
  );

  let answer: JSX.Element | null = null;
  let title = "";
  if (open === "left") {
    title = "What's left today";
    const r = leftToday(threads, followUpsToApprove);
    answer =
      r.total === 0 && r.followUpsToApprove === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing left. You are caught up.</p>
      ) : (
        <div className="space-y-2">
          <p className="text-sm">
            {r.total === 1 ? "1 thread needs your reply" : `${r.total} threads need your reply`}
            {r.followUpsToday > 0 ? ` (${r.followUpsToday} of them ${r.followUpsToday === 1 ? "is a follow-up" : "are follow-ups"} due today)` : ""}.
          </p>
          {r.byBucket.map((b) => (
            <button key={b.bucket} type="button" onClick={() => onGoBucket(b.bucket)} className="flex min-h-[44px] w-full items-center justify-between rounded-lg border px-4 py-2 text-sm hover:bg-muted/40">
              <span>{bucketLabel(b.bucket)}</span>
              <span className="font-medium">{b.count}</span>
            </button>
          ))}
          {r.followUpsToApprove > 0 && (
            <button type="button" onClick={() => onGoBucket("FOLLOWUPS")} className="flex min-h-[44px] w-full items-center justify-between rounded-lg border px-4 py-2 text-sm hover:bg-muted/40">
              <span>Follow-ups to approve</span>
              <span className="font-medium">{r.followUpsToApprove}</span>
            </button>
          )}
        </div>
      );
  } else if (open === "start") {
    const r = startWith(threads);
    title = r.first ? `Start with ${r.then.length + 1 === 1 ? "this one" : `these ${r.then.length + 1}`}` : "Start with";
    answer = r.first ? (
      <div className="space-y-2">
        {row(r.first, waitingReason(r.first))}
        {r.then.length > 0 && (
          <>
            <p className="pt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Then</p>
            {r.then.map((t) => row(t, waitingReason(t)))}
          </>
        )}
      </div>
    ) : (
      <p className="text-sm text-muted-foreground">Nothing needs a reply.</p>
    );
  } else if (open === "new") {
    title = "New since this morning";
    const items = newSinceMorning(threads, now);
    const since = now.getHours() >= 8 ? "8:00 AM" : "midnight";
    answer =
      items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing new since {since} that still needs your reply.</p>
      ) : (
        <div className="space-y-2">
          <p className="text-sm">
            {items.length === 1 ? "1 thread" : `${items.length} threads`} arrived since {since} and still need your reply.
          </p>
          {list(items, (t) => `Arrived ${format(new Date(t.lastInboundMs || 0), "h:mm a")}`)}
        </div>
      );
  } else if (open === "wait") {
    title = `Can wait until ${waitUntilLabel(now)}`;
    const items = canWait(threads);
    answer =
      items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing can wait right now.</p>
      ) : (
        <div className="space-y-2">
          <p className="text-sm">
            {items.length === 1 ? "1 thread can" : `${items.length} threads can`} wait until {waitUntilLabel(now)}.
          </p>
          {list(items, waitingReason)}
        </div>
      );
  }

  return (
    <div className="mt-6 max-w-xl font-sans">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {questions.map((q) => (
          <button
            key={q.key}
            type="button"
            aria-pressed={open === q.key}
            onClick={() => setOpen(open === q.key ? null : q.key)}
            className={`min-h-[56px] w-full rounded-full border-2 border-foreground/40 px-5 text-sm font-medium ${open === q.key ? "border-foreground bg-foreground text-background" : "hover:border-foreground hover:bg-muted/40"}`}
          >
            {q.label}
          </button>
        ))}
      </div>
      {answer && (
        <div className="mt-4 rounded-xl border-2 border-foreground bg-background p-4 text-left">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-base font-medium">{title}</span>
            <button type="button" onClick={() => setOpen(null)} className="text-xs text-muted-foreground underline">
              Close
            </button>
          </div>
          {answer}
        </div>
      )}
    </div>
  );
}
