import React, { useState, useRef, useCallback, useEffect, useLayoutEffect, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAllEmails, useArchivedEmails, useSpamEmails, useUpdateEmail, useCreateTriageFeedback, sendEmailViaWebhook, Email } from "@/lib/emailData";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import {
  Send,
  Mail,
  Plus,
  Paperclip,
  BookUser,
  Trash2,
  FileText,
  Archive,
  Inbox as InboxIcon,
  Search,
  Flag,
  RefreshCw,
  ShieldOff,
  CheckCircle,
  Info,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Portal as TooltipPortal } from "@radix-ui/react-tooltip";
import { toast } from "sonner";
import { AttachmentPicker, AttachedFile } from "@/components/AttachmentPicker";
import { FormattingToolbar } from "@/components/FormattingToolbar";
import { ThreadView } from "@/components/inbox/ThreadView";
import { DraftEditor } from "@/components/inbox/DraftEditor";
import { TemplateShortcuts } from "@/components/TemplateShortcuts";
import {
  displaySenderName,
  formatTime,
  formatAge,
  parseAttachments,
  stripN8nFooter,
  SIGNATURE,
} from "@/components/inbox/InboxHelpers";
import { buildNeedsReplyEmails, getDueFollowUps } from "@/lib/emailHelpers";
import { BUCKETS, countNewByBucket, normalizeBucket, type BucketKey } from "@/lib/buckets";
import { weekdayHoursBetween, formatWait, threadClockStart, autoFlag, FOLLOW_UP_LABEL } from "@/lib/flags";
import { useDueFollowUps } from "@/lib/followUpData";
import { FollowUpList } from "@/components/inbox/FollowUpList";
import { AskBox } from "@/components/inbox/AskBox";
import type { AskThread } from "@/lib/askBox";
import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { getThreadReminder, isReminderDormant, setThreadReminder } from "@/lib/reminders";
import { locateThread } from "@/lib/emailLocation";
import { useLocation, useNavigate } from "react-router-dom";
import {
  getContributorCount,
  getShownContributorMessages,
  getOverflowContributorFirstNames,
  extractFirstName,
  extractSnippet,
  ABU_EMAILS,
  isInboundMessage,
} from "@/lib/threadHelpers";

type MainTab = "needs_reply" | "waiting" | "spam" | "archive";

function HeaderInfo({ label, text }: { label: string; text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          aria-label={`About ${label}`}
          className="ml-1 inline-flex shrink-0 cursor-help items-center text-muted-foreground"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setOpen(true);
          }}
        >
          <Info size={12} aria-hidden="true" />
        </span>
      </TooltipTrigger>
      <TooltipPortal>
        <TooltipContent side="top" align="start" collisionPadding={16} className="w-64 max-w-[calc(100vw-2rem)] whitespace-normal text-left text-xs">{text}</TooltipContent>
      </TooltipPortal>
    </Tooltip>
  );
}

export default function Inbox() {
  const [mainTab, setMainTab] = useState<MainTab>("needs_reply");
  const [selectedBucket, setSelectedBucket] = useState<BucketKey | "ALL" | "HOME" | "FOLLOWUPS" | "REMINDERS">("HOME");
  const [nowMs, setNowMs] = useState(Date.now());
  const [askOpen, setAskOpen] = useState(false);
  const todayStr = format(new Date(nowMs), "yyyy-MM-dd");
  const [searchQuery, setSearchQuery] = useState("");
  const [archiveFilterQuoted, setArchiveFilterQuoted] = useState(false);
  const [archiveFilterAttachments, setArchiveFilterAttachments] = useState(false);
  const [archiveFilterReceipt, setArchiveFilterReceipt] = useState(false);
  const [archiveFilterOther, setArchiveFilterOther] = useState(false);
  const [archiveSearchQuery, setArchiveSearchQuery] = useState("");
  const [archiveSearchDebounced, setArchiveSearchDebounced] = useState("");
  const [threadEmail, setThreadEmail] = useState<Email | null>(null);
  const [draftEmail, setDraftEmail] = useState<Email | null>(null);
  const [crossThreadBack, setCrossThreadBack] = useState<{ id: string; subject: string } | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeTo, setComposeTo] = useState("");
  const [composeCc, setComposeCc] = useState("");
  const [composeBcc, setComposeBcc] = useState("");
  const [showCcField, setShowCcField] = useState(false);
  const [composeSubject, setComposeSubject] = useState("");
  const [composeBody, setComposeBody] = useState("");
  const [composeEmailRef, setComposeEmailRef] = useState<Email | null>(null);
  const [composeAttachments, setComposeAttachments] = useState<AttachedFile[]>([]);
  const [sending, setSending] = useState<string | null>(null);
  const [toSuggestions, setToSuggestions] = useState<{ email: string; name?: string }[]>([]);
  const [ccSuggestions, setCcSuggestions] = useState<{ email: string; name?: string }[]>([]);
  const [showToSuggestions, setShowToSuggestions] = useState(false);
  const [showCcSuggestions, setShowCcSuggestions] = useState(false);
  const [contactsOpen, setContactsOpen] = useState(false);
  const [contacts, setContacts] = useState<{ id: string; email: string; name: string | null }[]>([]);
  const [newContactEmail, setNewContactEmail] = useState("");
  const [newContactName, setNewContactName] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [spamDeleteAllOpen, setSpamDeleteAllOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Archive label prompt state
  const [archiveLabelOpen, setArchiveLabelOpen] = useState(false);
  const [archiveLabelTargetIds, setArchiveLabelTargetIds] = useState<string[]>([]);
  const composeBodyRef = useRef<HTMLDivElement>(null);
  const composeCcRef = useRef<HTMLInputElement>(null);
  const composeBccRef = useRef<HTMLInputElement>(null);

  const { data: activeEmails = [], isLoading } = useAllEmails();
  const { data: archivedRaw = [] } = useArchivedEmails(mainTab === "archive");
  const { data: spamRaw = [] } = useSpamEmails();
  const { data: dueFollowUps = [], isLoading: followUpsLoading } = useDueFollowUps();
  useEffect(() => {
    if (selectedBucket === "FOLLOWUPS" && !followUpsLoading && dueFollowUps.length === 0) {
      setSelectedBucket("HOME");
    }
  }, [selectedBucket, followUpsLoading, dueFollowUps.length]);
  const allEmails = useMemo(() => {
    const m = new Map<string, Email>();
    for (const e of [...activeEmails, ...archivedRaw, ...spamRaw]) m.set(e.id, e);
    return Array.from(m.values());
  }, [activeEmails, archivedRaw, spamRaw]);
  const queryClient = useQueryClient();
  const routerLocation = useLocation();
  const routerNavigate = useNavigate();
  const [pendingOpenId, setPendingOpenId] = useState<string | null>(
    () => (routerLocation.state as { openEmailId?: string } | null)?.openEmailId ?? null,
  );
  useEffect(() => {
    queryClient.invalidateQueries({ queryKey: ["inbox_counts"] });
  }, [todayStr, queryClient]);

  useEffect(() => {
    const interval = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(interval);
  }, []);

  // Debounce archive search
  useEffect(() => {
    const timer = setTimeout(() => setArchiveSearchDebounced(archiveSearchQuery), 300);
    return () => clearTimeout(timer);
  }, [archiveSearchQuery]);

  // Derived lists for each tab

  // Count of emails per thread across all statuses except deleted/spam
  const threadCountMap = useMemo(() => {
    const map = new Map<string, number>();
    allEmails.forEach((e) => {
      if (!e.thread_id) return;
      if (e.status === "deleted" || e.status === "spam") return;
      if (e.category === "SPAM" || (e as any).tier === "SPAM") return;
      map.set(e.thread_id, (map.get(e.thread_id) || 0) + 1);
    });
    return map;
  }, [allEmails]);

  // Map of thread_id -> all emails in that thread (no status filtering — we want
  // every contributor visible for multi-party snippet rendering).
  const threadEmailsMap = useMemo(() => {
    const map = new Map<string, Email[]>();
    allEmails.forEach((e) => {
      if (!e.thread_id) return;
      const arr = map.get(e.thread_id);
      if (arr) arr.push(e);
      else map.set(e.thread_id, [e]);
    });
    return map;
  }, [allEmails]);

  const dueFollowUpKeys = useMemo(
    () => new Set(getDueFollowUps(allEmails, todayStr).map((f) => f.key)),
    [allEmails, todayStr],
  );

  const getRowFlag = (email: Email) => {
    const siblings = email.thread_id ? threadEmailsMap.get(email.thread_id) || [email] : [email];
    const anyUrgent = siblings.some((e) => e.is_urgent === true);
    const bucket = normalizeBucket(email.bucket);
    const followUp = mainTab === "needs_reply" && dueFollowUpKeys.has(email.thread_id || email.id);
    const rowTimeMs = new Date((email as any).original_sent_at || email.created_at).getTime();
    const waitHours = mainTab === "needs_reply" && !followUp
      ? weekdayHoursBetween(threadClockStart(siblings, rowTimeMs), nowMs)
      : 0;
    const auto: "none" | "hollow" | "solid" = followUp ? "solid" : mainTab === "needs_reply" ? autoFlag(bucket, waitHours) : "none";
    const shown: "none" | "hollow" | "solid" = anyUrgent || auto === "solid" ? "solid" : auto === "hollow" ? "hollow" : "none";
    const flagTitle = followUp ? FOLLOW_UP_LABEL
      : auto === "solid"
      ? "Quote needed"
      : shown === "solid" ? "Flagged by you — click to remove"
      : "Flag this thread";
    return { auto, shown, waitHours, flagTitle, bucket, anyUrgent, followUp };
  };

  const needsReplyEmails = useMemo(() => buildNeedsReplyEmails(allEmails, todayStr), [allEmails, todayStr]);
  const needsReplyKeys = useMemo(
    () => new Set(needsReplyEmails.map((e) => e.thread_id || e.id)),
    [needsReplyEmails],
  );

  const bucketCounts = useMemo(() => {
    const counts: Record<BucketKey, number> = {
      QUOTE_NEEDED: 0, ARTWORK: 0, ORDER: 0, BILLS: 0, GENERAL: 0, FYI: 0,
    };
    for (const email of needsReplyEmails) counts[normalizeBucket(email.bucket)] += 1;
    return counts;
  }, [needsReplyEmails]);
  const newByBucket = useMemo(
    () => countNewByBucket(needsReplyEmails, (e) => (e.thread_id ? threadEmailsMap.get(e.thread_id) || [e] : [e])),
    [needsReplyEmails, threadEmailsMap],
  );
  const totalNew = Object.values(newByBucket).reduce((a, b) => a + b, 0);

  const waitingEmails = useMemo(() => {
    const getTime = (e: Email) => new Date(e.created_at || 0).getTime();
    // For Waiting on Them, prefer approved_sent_at (when reply was sent) and fall back to created_at
    const getWaitingTime = (e: Email) => new Date((e as any).approved_sent_at || e.created_at || 0).getTime();
    const excludeStatuses = new Set(["deleted", "archived", "spam", "resolved"]);

    // For each thread, find the most recent non-excluded email
    const latestByThread = new Map<string, Email>();
    allEmails
      .filter((e) => e.thread_id && !excludeStatuses.has(e.status || ""))
      .sort((a, b) => getTime(b) - getTime(a))
      .forEach((e) => {
        if (!latestByThread.has(e.thread_id!)) latestByThread.set(e.thread_id!, e);
      });

    // A thread qualifies if its latest email is outbound OR has status='waiting'
    const result: Email[] = [];
    latestByThread.forEach((latest) => {
      if ((latest as any).direction === "outbound" || latest.status === "waiting") {
        result.push(latest);
      }
    });

    // Also include non-threaded emails with status='waiting'
    allEmails.filter((e) => !e.thread_id && e.status === "waiting").forEach((e) => result.push(e));

    return result.sort((a, b) => getWaitingTime(b) - getWaitingTime(a));
  }, [allEmails]);

  const spamEmails = useMemo(
    () => spamRaw,
    [spamRaw],
  );

  const datedReminders = useMemo(() => {
    const seen = new Set<string>();
    const result: { email: Email; date: string }[] = [];
    for (const email of allEmails) {
      const key = email.thread_id || email.id;
      if (seen.has(key)) continue;
      seen.add(key);
      if (needsReplyKeys.has(key)) continue;
      const rows = email.thread_id ? threadEmailsMap.get(email.thread_id) || [email] : [email];
      const date = getThreadReminder(rows);
      if (date) {
        const newest = rows.reduce((a, b) => new Date(b.created_at || 0).getTime() > new Date(a.created_at || 0).getTime() ? b : a);
        result.push({ email: newest, date });
      }
    }
    return result.sort((a, b) => a.date.localeCompare(b.date));
  }, [allEmails, threadEmailsMap, needsReplyKeys]);
  const undatedWaiting = useMemo(() => waitingEmails.filter((email) =>
    !getThreadReminder(email.thread_id ? threadEmailsMap.get(email.thread_id) || [email] : [email])
  ), [waitingEmails, threadEmailsMap]);
  const showReminders = datedReminders.length > 0 || undatedWaiting.length > 0;

  /* "Open in Inbox" from Search: jump to where the thread lives and open it. */
  useEffect(() => {
    if (!pendingOpenId || isLoading) return;
    let cancelled = false;
    (async () => {
      let row = allEmails.find((e) => e.id === pendingOpenId);
      if (!row) {
        const { data } = await supabase.from("emails").select("*").eq("id", pendingOpenId).single();
        row = (data as unknown as Email) || undefined;
      }
      if (cancelled) return;
      setPendingOpenId(null);
      routerNavigate("/inbox", { replace: true, state: null });
      if (!row) {
        toast.error("Couldn't find that email");
        return;
      }
      const loc = locateThread(row, needsReplyEmails, [...datedReminders.map((r) => r.email), ...undatedWaiting]);
      if (loc.kind === "trash") {
        routerNavigate("/trash");
        return;
      }
      if (loc.kind === "spam") setMainTab("spam");
      else if (loc.kind === "archive") setMainTab("archive");
      else {
        setMainTab("needs_reply");
        setSelectedBucket(loc.kind === "reminders" ? "REMINDERS" : loc.bucket);
      }
      setThreadEmail(loc.kind === "needs_reply" || loc.kind === "reminders" ? loc.open : row);
    })();
    return () => {
      cancelled = true;
    };
  }, [pendingOpenId, isLoading, allEmails, needsReplyEmails, datedReminders, undatedWaiting]);

  const archivedEmails = useMemo(() => {
    let list = archivedRaw;

    if (archiveFilterQuoted) list = list.filter((e) => e.quoted_at != null);
    if (archiveFilterAttachments) {
      list = list.filter((e) => {
        const atts = parseAttachments(e.attachments);
        return atts.length > 0;
      });
    }
    if (archiveFilterReceipt) list = list.filter((e) => e.label === "receipt");
    if (archiveFilterOther) list = list.filter((e) => e.label === "other");

    if (archiveSearchDebounced.trim()) {
      const q = archiveSearchDebounced.toLowerCase();
      list = list.filter(
        (e) =>
          e.subject?.toLowerCase().includes(q) ||
          e.from_name?.toLowerCase().includes(q) ||
          e.from_email?.toLowerCase().includes(q) ||
          e.body?.toLowerCase().includes(q),
      );
    }

    const getTime = (e: Email) => new Date(e.created_at || 0).getTime();
    const latestByThread = new Map<string, Email>();
    const result: Email[] = [];
    list
      .slice()
      .sort((a, b) => getTime(b) - getTime(a))
      .forEach((e) => {
        if (!e.thread_id) {
          result.push(e);
        } else if (!latestByThread.has(e.thread_id)) {
          latestByThread.set(e.thread_id, e);
        }
      });
    latestByThread.forEach((e) => result.push(e));
    return result.sort((a, b) => getTime(b) - getTime(a));
  }, [
    allEmails,
    archivedRaw,
    archiveFilterQuoted,
    archiveFilterAttachments,
    archiveFilterReceipt,
    archiveFilterOther,
    archiveSearchDebounced,
  ]);

  // Clear selection when switching tabs
  useEffect(() => {
    setSelectedIds(new Set());
  }, [mainTab, selectedBucket]);

  // Keep threadEmail in sync
  useEffect(() => {
    if (threadEmail) {
      const updated = allEmails.find((e) => e.id === threadEmail.id);
      if (updated && (updated.status !== threadEmail.status || updated.remind_on !== threadEmail.remind_on || updated.remind_set_at !== threadEmail.remind_set_at)) {
        setThreadEmail(updated);
      }
    }
  }, [allEmails, threadEmail]);

  // Mark-as-read on drawer CLOSE (or thread switch).
  // Tracks the previously open thread_id; when it changes (incl. -> null), fires
  // ONE supabase update marking all is_read=false rows in that thread as read.
  const prevThreadIdRef = useRef<string | null>(null);
  useEffect(() => {
    const currentThreadId = threadEmail?.thread_id ?? threadEmail?.id ?? null;
    const prev = prevThreadIdRef.current;
    if (prev && prev !== currentThreadId) {
      (async () => {
        try {
          if (prev.length > 0 && !prev.startsWith("manual-")) {
            // Update 1: explicit inbound rows
            await supabase
              .from("emails")
              .update({ is_read: true } as any)
              .eq("thread_id", prev)
              .eq("is_read", false)
              .eq("direction", "inbound");
            // Update 2: legacy direction=null rows from non-Abu senders
            const abuEmailsArray = Array.from(ABU_EMAILS);
            await supabase
              .from("emails")
              .update({ is_read: true } as any)
              .eq("thread_id", prev)
              .eq("is_read", false)
              .is("direction", null)
              .not("from_email", "in", `(${abuEmailsArray.map((e) => `"${e}"`).join(",")})`);
          } else {
            // Non-threaded fallback: mark by id
            await supabase
              .from("emails")
              .update({ is_read: true } as any)
              .eq("id", prev)
              .eq("is_read", false);
          }
          queryClient.invalidateQueries({ queryKey: ["emails"] });
          queryClient.invalidateQueries({ queryKey: ["all-emails"] });
          queryClient.invalidateQueries({ queryKey: ["inbox_counts"] });
          queryClient.invalidateQueries({ queryKey: ["thread-messages", prev] });
        } catch (err) {
          console.error("Mark-as-read on close failed:", err);
        }
      })();
    }
    prevThreadIdRef.current = currentThreadId;
  }, [threadEmail, queryClient]);

  // Keep draftEmail in sync
  useEffect(() => {
    if (draftEmail) {
      const updated = allEmails.find((e) => e.id === draftEmail.id);
      if (updated && updated.status !== draftEmail.status) {
        if (updated.status === "resolved" || updated.status === "approved_sent") {
          setDraftEmail(null);
        } else {
          setDraftEmail(updated);
        }
      }
    }
  }, [allEmails, draftEmail]);

  useLayoutEffect(() => {
    if (!showCcField) return;

    if (composeCcRef.current && composeCcRef.current.value !== composeCc) {
      composeCcRef.current.value = composeCc;
    }

    if (composeBccRef.current && composeBccRef.current.value !== composeBcc) {
      composeBccRef.current.value = composeBcc;
    }
  }, [composeCc, composeBcc, showCcField]);

  // Contacts
  const loadContacts = useCallback(async () => {
    const { data } = await supabase
      .from("contacts")
      .select("id, email, name")
      .order("created_at", { ascending: false });
    if (data) setContacts(data as any);
  }, []);
  useEffect(() => {
    loadContacts();
  }, [loadContacts]);

  const addContact = async () => {
    if (!newContactEmail.trim()) return;
    await supabase
      .from("contacts")
      .insert({ email: newContactEmail.trim(), name: newContactName.trim() || null } as any);
    setNewContactEmail("");
    setNewContactName("");
    loadContacts();
    toast.success("Contact added");
  };
  const deleteContact = async (id: string) => {
    await supabase.from("contacts").delete().eq("id", id);
    loadContacts();
    toast.success("Contact removed");
  };

  // Autocomplete
  const searchEmailsAndContacts = useCallback(async (query: string) => {
    if (query.length < 2) return [];
    const [emailRes, contactRes] = await Promise.all([
      supabase.from("emails").select("from_email, from_name").ilike("from_email", `%${query}%`).limit(10),
      supabase.from("contacts").select("email, name").or(`email.ilike.%${query}%,name.ilike.%${query}%`).limit(10),
    ]);
    const seen = new Set<string>();
    const results: { email: string; name?: string }[] = [];
    (contactRes.data || []).forEach((c: any) => {
      if (c.email && !seen.has(c.email.toLowerCase())) {
        seen.add(c.email.toLowerCase());
        results.push({ email: c.email, name: c.name || undefined });
      }
    });
    (emailRes.data || []).forEach((e: any) => {
      if (e.from_email && !seen.has(e.from_email.toLowerCase())) {
        seen.add(e.from_email.toLowerCase());
        results.push({ email: e.from_email, name: e.from_name || undefined });
      }
    });
    return results.slice(0, 8);
  }, []);

  const handleToChange = async (value: string) => {
    setComposeTo(value);
    if (value.length >= 2) {
      const s = await searchEmailsAndContacts(value);
      setToSuggestions(s);
      setShowToSuggestions(s.length > 0);
    } else setShowToSuggestions(false);
  };
  const handleCcChange = async (value: string) => {
    setComposeCc(value);
    const lastPart = value.split(",").pop()?.trim() || "";
    if (lastPart.length >= 2) {
      const s = await searchEmailsAndContacts(lastPart);
      setCcSuggestions(s);
      setShowCcSuggestions(s.length > 0);
    } else setShowCcSuggestions(false);
  };
  const selectToSuggestion = (email: string) => {
    setComposeTo(email);
    setShowToSuggestions(false);
    setShowCcSuggestions(false);
  };
  const selectCcSuggestion = (email: string) => {
    const parts = composeCc
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    parts[parts.length - 1] = email;
    setComposeCc(parts.join(", "));
    setShowCcSuggestions(false);
  };

  const handleComposeSend = async () => {
    if (!composeTo.trim() || !composeSubject.trim()) {
      toast.error("Please fill in To and Subject");
      return;
    }
    setSending("compose");
    try {
      const htmlContent = stripN8nFooter(composeBodyRef.current?.innerHTML || composeBody);
      const isNewEmail = !composeEmailRef?.gmail_id;
      const isBrandNew = !composeEmailRef?.id && !composeEmailRef?.gmail_id;

      const payload: any = {
        to_email: composeTo,
        subject: composeSubject,
        draft: htmlContent,
        cc: composeCc || undefined,
        bcc: composeBcc || undefined,
        attachments: composeAttachments.map((a) => ({ filename: a.filename, mimeType: a.mimeType, data: a.data })),
      };
      if (isNewEmail) {
        payload.action = "send_new";
        payload.email_id = composeEmailRef?.id || "";
      } else {
        payload.gmail_id = composeEmailRef?.gmail_id;
        payload.email_id = composeEmailRef?.id;
      }
      const WEBHOOK_URL = "https://bottlesandprint.app.n8n.cloud/webhook/email-actions";
      const action = isNewEmail ? "send_new" : "send_email";
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);
      let response: Response;
      try {
        response = await fetch(WEBHOOK_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, ...payload }),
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
      const parsed = await response.json().catch(() => ({}));
      if (action === "send_new" || action === "send_email") {
        if (!parsed?.gmail_message_id) {
          throw new Error("Send not confirmed — check Gmail Sent before retrying");
        }
      }

      // Only insert the WAITING ON THEM record after webhook verification succeeds
      if (isBrandNew) {
        try {
          const toMatch = composeTo.match(/^(.+?)\s*<(.+?)>$/);
          const recipientName = toMatch ? toMatch[1].trim() : composeTo.trim();
          const recipientEmail = toMatch ? toMatch[2].trim() : composeTo.trim();
          await supabase.from("emails").insert({
            gmail_id: "manual-" + Date.now(),
            from_email: recipientEmail,
            from_name: recipientName,
            subject: composeSubject,
            draft_response: htmlContent,
            status: "approved_sent",
            approved_sent_at: new Date().toISOString(),
            direction: "outbound",
            category: "outbound",
            created_at: new Date().toISOString(),
          } as any);
          queryClient.invalidateQueries({ queryKey: ["emails"] });
        } catch (insertErr) {
          console.error("Failed to insert sent email record:", insertErr);
        }
      }

      toast.success("Email sent");
      setComposeOpen(false);
      setComposeTo("");
      setComposeCc("");
      setComposeBcc("");
      setShowCcField(false);
      setComposeSubject("");
      setComposeBody("");
      setComposeEmailRef(null);
      setComposeAttachments([]);
    } catch (err) {
      console.error("Compose send error:", err);
      toast.error(err instanceof Error ? err.message : "Failed to send");
    }
    setSending(null);
  };

  const navigateToEmailById = async (id: string) => {
    setThreadEmail(null);
    setDraftEmail(null);
    setTimeout(async () => {
      const target = allEmails.find((e) => e.id === id);
      if (target) {
        setThreadEmail(target);
        return;
      }
      const { data } = await supabase.from("emails").select("*").eq("id", id).single();
      if (data) setThreadEmail(data as any);
    }, 100);
  };

  // Bulk actions
  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  // Archive with label prompt
  const archiveWithLabel = async (ids: string[], label: string | null) => {
    const now = new Date().toISOString();
    const updates: any = { status: "resolved", draft_response: null, resolved_at: now };
    if (label) updates.label = label;
    for (const id of ids) {
      await supabase.from("emails").update(updates).eq("id", id);
      const email = allEmails.find((e) => e.id === id);
      if (email?.thread_id) {
        await supabase
          .from("emails")
          .update({ status: "resolved", draft_response: null, resolved_at: now } as any)
          .eq("thread_id", email.thread_id)
          .in("status", ["pending", "needs_response"])
          .neq("id", id);
      }
      if (email && !(await setThreadReminder(email, null))) toast.error("Couldn't clear the reminder");
      if (email) queryClient.invalidateQueries({ queryKey: ["thread-messages", email.thread_id] });
    }
    queryClient.invalidateQueries({ queryKey: ["emails"] });
    toast.success(`Archived ${ids.length} email(s)`);
    queryClient.invalidateQueries({ queryKey: ["inbox_counts"] });
    setArchiveLabelOpen(false);
    setArchiveLabelTargetIds([]);
    setSelectedIds(new Set());
  };

  const handleUnarchive = async (email: Email) => {
    const updates = { status: "needs_response", resolved_at: null } as any;
    const { error } = await supabase.from("emails").update(updates).eq("id", email.id);
    if (error) {
      toast.error("Couldn't move back to Needs My Reply");
      return;
    }
    if (email.thread_id) {
      const { error: threadError } = await supabase
        .from("emails")
        .update(updates)
        .eq("thread_id", email.thread_id)
        .eq("status", "resolved")
        .neq("id", email.id);
      if (threadError) {
        queryClient.invalidateQueries({ queryKey: ["emails"] });
        toast.error("Couldn't move the whole thread back to Needs My Reply");
        return;
      }
    }
    queryClient.invalidateQueries({ queryKey: ["emails"] });
    queryClient.invalidateQueries({ queryKey: ["inbox_counts"] });
    queryClient.invalidateQueries({ queryKey: ["thread-messages", email.thread_id] });
    toast.success("Moved back to Needs My Reply");
  };

  const initiateArchive = (ids: string[]) => {
    const needsLabel = ids.some((id) => {
      const email = allEmails.find((e) => e.id === id);
      return !email?.label;
    });
    if (needsLabel) {
      setArchiveLabelTargetIds(ids);
      setArchiveLabelOpen(true);
    } else {
      archiveWithLabel(ids, null);
    }
  };

  const bulkArchive = () => initiateArchive(Array.from(selectedIds));

  // Delete: set status=deleted, deleted_at=now, keep in DB for trash
  const deleteEmails = async (ids: Set<string> | string[]) => {
    const idArray = Array.from(ids);
    if (idArray.length === 0) return;
    const WEBHOOK_URL = "https://bottlesandprint.app.n8n.cloud/webhook/email-actions";
    const now = new Date().toISOString();
    const results = await Promise.allSettled(
      idArray.map(async (id) => {
        const email = allEmails.find((row) => row.id === id);
        const payload = { action: "delete", gmail_id: email?.gmail_id || "", email_id: id };
        console.log("[Delete] Request:", { url: WEBHOOK_URL, method: "POST", payload });
        const res = await fetch(WEBHOOK_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const responseBody = await res.text();
        console.log("[Delete] Response:", { status: res.status, body: responseBody, emailId: id });
        if (!res.ok) throw new Error(`Delete webhook failed for ${id} (${res.status})`);
        return id;
      }),
    );
    const successfulIds = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    if (successfulIds.length > 0) {
      await supabase
        .from("emails")
        .update({ status: "deleted", deleted_at: now } as any)
        .in("id", successfulIds);
      // Cascade: mark sibling thread emails (still in pending/needs_response) as deleted in DB only
      for (const id of successfulIds) {
        const email = allEmails.find((e) => e.id === id);
        if (email?.thread_id) {
          await supabase
            .from("emails")
            .update({ status: "deleted", deleted_at: now } as any)
            .eq("thread_id", email.thread_id)
            .in("status", ["pending", "needs_response"])
            .neq("id", id);
        }
      }
      queryClient.invalidateQueries({ queryKey: ["emails"] });
    }
    if (successfulIds.length > 0) toast.success(`Deleted ${successfulIds.length} email(s)`);
    else toast.error("Failed to delete email(s)");
    setSelectedIds(new Set());
    setDeleteConfirmOpen(false);
  };

  // Delete from detail view
  const handleDeleteFromDetail = async (email: Email) => {
    setThreadEmail(null);
    await deleteEmails([email.id]);
  };

  const bulkDelete = () => deleteEmails(selectedIds);

  const setThreadUrgent = async (email: Email, value: boolean) => {
    const query = supabase.from("emails").update({ is_urgent: value });
    const { error } = email.thread_id
      ? await query.eq("thread_id", email.thread_id)
      : await query.eq("id", email.id);
    if (error) {
      toast.error("Couldn't update the flag");
      return false;
    }
    queryClient.invalidateQueries({ queryKey: ["emails"] });
    return true;
  };

  const bulkToggleUrgent = async () => {
    const seen = new Set<string>();
    for (const id of selectedIds) {
      const email = allEmails.find((e) => e.id === id);
      if (!email) continue;
      const key = email.thread_id ? `thread:${email.thread_id}` : `email:${email.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const siblings = email.thread_id ? threadEmailsMap.get(email.thread_id) || [email] : [email];
      if (!(await setThreadUrgent(email, !siblings.some((sibling) => sibling.is_urgent === true)))) return;
    }
    toast.success(`Updated flags on ${seen.size} thread(s)`);
    setSelectedIds(new Set());
  };

  const markAsRead = async (emailId: string) => {
    await supabase
      .from("emails")
      .update({ is_read: true } as any)
      .eq("id", emailId);
    queryClient.invalidateQueries({ queryKey: ["emails"] });
  };

  const toggleThreadFlag = async (email: Email) => {
    const siblings = email.thread_id ? threadEmailsMap.get(email.thread_id) || [email] : [email];
    await setThreadUrgent(email, !siblings.some((sibling) => sibling.is_urgent === true));
  };

  const toggleUrgent = async (e: React.MouseEvent, email: Email) => {
    e.stopPropagation();
    await toggleThreadFlag(email);
  };

  const handleOpenEmail = (email: Email) => {
    // Mark-as-read happens on drawer CLOSE, not on row click.
    setThreadEmail(email);
  };

  const handleNotSpam = async (e: React.MouseEvent, emailId: string) => {
    e.stopPropagation();
    await supabase
      .from("emails")
      .update({ category: "SALES", status: "needs_response", tier: null, resolved_at: null } as any)
      .eq("id", emailId);
    queryClient.invalidateQueries({ queryKey: ["emails"] });
    toast.success("Moved to Needs My Reply");
  };

  const handleDeleteAllSpam = async () => {
    const now = new Date().toISOString();
    const spamIds = spamEmails.map((e) => e.id);
    if (spamIds.length === 0) return;
    await supabase
      .from("emails")
      .update({ status: "deleted", deleted_at: now } as any)
      .in("id", spamIds);
    queryClient.invalidateQueries({ queryKey: ["emails"] });
    toast.success(`Deleted ${spamIds.length} spam emails`);
    setSpamDeleteAllOpen(false);
  };

  // Update label on archived email
  const handleUpdateLabel = async (emailId: string, label: string | null) => {
    await supabase
      .from("emails")
      .update({ label } as any)
      .eq("id", emailId);
    queryClient.invalidateQueries({ queryKey: ["emails"] });
    toast.success(label ? `Labeled as ${label}` : "Label removed");
  };

  const handleMoveToBucket = async (email: Email, bucket: BucketKey) => {
    const base = supabase.from("emails").update({ bucket, bucket_set_by: "me" });
    const { data, error } = await (email.thread_id
      ? base.eq("thread_id", email.thread_id)
      : base.eq("id", email.id)
    ).select("id");
    if (error) { toast.error("Couldn't move this thread"); return; }
    queryClient.invalidateQueries({ queryKey: ["emails"] });
    const label = BUCKETS.find((b) => b.key === bucket)?.label ?? bucket;
    const n = data?.length ?? 0;
    toast.success(`Moved to ${label} (${n} ${n === 1 ? "message" : "messages"})`);
  };

  const threadBucket = threadEmail
    ? normalizeBucket(
        (needsReplyEmails.find((e) =>
          threadEmail.thread_id ? e.thread_id === threadEmail.thread_id : e.id === threadEmail.id
        ) ?? threadEmail).bucket
      )
    : undefined;

  const panelRow = threadEmail
    ? (needsReplyEmails.find((e) => threadEmail.thread_id ? e.thread_id === threadEmail.thread_id : e.id === threadEmail.id) ?? threadEmail)
    : null;
  const panelFlag = mainTab === "needs_reply" && panelRow ? getRowFlag(panelRow) : null;
  /* A due follow-up always opens as its cleaned row (blank Reply), even when it was opened from the Reminders list. */
  const openEmail = threadEmail && panelRow && dueFollowUpKeys.has(threadEmail.thread_id || threadEmail.id) ? panelRow : threadEmail;

  // Get displayed emails for current tab
  const displayedEmails = useMemo(() => {
    let list: Email[] = [];
    switch (mainTab) {
      case "needs_reply":
        list = needsReplyEmails;
        break;
      case "waiting":
        list = waitingEmails;
        break;
      case "spam":
        list = spamEmails;
        break;
      case "archive":
        list = archivedEmails;
        break;
    }
    if (mainTab === "needs_reply" && selectedBucket !== "ALL" && selectedBucket !== "HOME" && selectedBucket !== "FOLLOWUPS" && selectedBucket !== "REMINDERS") {
      list = list.filter((e) => normalizeBucket(e.bucket) === selectedBucket);
    }
    if (mainTab !== "archive" && searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (e) =>
          e.subject?.toLowerCase().includes(q) ||
          e.from_name?.toLowerCase().includes(q) ||
          e.from_email?.toLowerCase().includes(q) ||
          e.body?.toLowerCase().includes(q),
      );
    }
    return list;
  }, [mainTab, needsReplyEmails, waitingEmails, spamEmails, archivedEmails, searchQuery, selectedBucket]);

  // Needs My Reply landing: shown until a real bucket or a search takes over
  const showHomeLanding =
    mainTab === "needs_reply" && selectedBucket === "HOME" && searchQuery.trim() === "";

  /* Ask box input (landing only): one entry per Needs My Reply thread. */
  const askThreads: AskThread[] = showHomeLanding
    ? needsReplyEmails.map((email) => {
        const flag = getRowFlag(email);
        const siblings = email.thread_id ? threadEmailsMap.get(email.thread_id) || [email] : [email];
        let lastInboundMs: number | null = null;
        for (const sibling of siblings) {
          if (!isInboundMessage(sibling)) continue;
          const ms = new Date((sibling as any).original_sent_at || sibling.created_at || 0).getTime();
          if (lastInboundMs === null || ms > lastInboundMs) lastInboundMs = ms;
        }
        return {
          id: email.id,
          bucket: flag.bucket,
          name: displaySenderName(email.from_name, email.from_email),
          subject: email.subject || "(no subject)",
          waitHours: flag.waitHours,
          red: flag.shown === "solid",
          followUp: flag.followUp,
          lastInboundMs,
        };
      })
    : [];

  // Tab counts
  const tabCounts = useMemo(
    () => ({
      needs_reply: needsReplyEmails.length,
      waiting: waitingEmails.length,
      spam: spamEmails.length,
      archive: archivedEmails.length,
    }),
    [needsReplyEmails, waitingEmails, spamEmails, archivedEmails],
  );

  // Select All logic
  const allVisibleSelected = displayedEmails.length > 0 && displayedEmails.every((e) => selectedIds.has(e.id));
  const someVisibleSelected = displayedEmails.some((e) => selectedIds.has(e.id));
  const handleSelectAll = (checked: boolean | "indeterminate") => {
    if (checked === true) setSelectedIds(new Set(displayedEmails.map((e) => e.id)));
    else setSelectedIds(new Set());
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await fetch("https://bottlesandprint.app.n8n.cloud/webhook/manual-refresh");
      toast("Checking for new emails…", { duration: 3000 });
      setTimeout(() => queryClient.invalidateQueries({ queryKey: ["emails"] }), 3000);
    } catch {
      toast.error("Refresh failed");
    } finally {
      setRefreshing(false);
    }
  };

  const TABS: { key: MainTab; label: string }[] = [
    { key: "needs_reply", label: "NEEDS MY REPLY" },
    { key: "waiting", label: "WAITING ON THEM" },
    { key: "spam", label: "SPAM" },
    { key: "archive", label: "ARCHIVE" },
  ];

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1200px]">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <h1 className="text-2xl font-serif font-normal">Email</h1>
        <div className="flex items-center gap-2">
          <Button
            size="icon"
            variant="outline"
            className="md:hidden rounded-xl min-h-[44px] min-w-[44px]"
            onClick={handleRefresh}
            disabled={refreshing}
          >
            <RefreshCw size={16} className={refreshing ? "animate-spin" : ""} />
          </Button>
          <Button
            size="sm"
            className="rounded-xl gap-1 min-h-[44px]"
            onClick={() => {
              setComposeOpen(true);
              setComposeEmailRef(null);
              setComposeBody(SIGNATURE);
              setComposeAttachments([]);
            }}
          >
            <Plus size={14} /> Compose
          </Button>
        </div>
      </div>

      {/* 4 TABS */}
      <div className="flex items-center gap-1 bg-muted/50 rounded-xl p-1 max-w-full overflow-x-auto [-webkit-overflow-scrolling:touch] scrollbar-none">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => {
              setMainTab(tab.key);
              if (tab.key === "needs_reply") setSelectedBucket("HOME");
            }}
            className={`px-4 py-2 rounded-lg text-xs font-sans font-semibold tracking-wide transition-colors min-h-[40px] whitespace-nowrap flex items-center gap-1.5 ${
              mainTab === tab.key ? "bg-card shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
            {tab.key !== "archive" && tabCounts[tab.key] > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary font-medium">
                {tabCounts[tab.key]}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="flex flex-col md:flex-row gap-4 items-start">
        {mainTab === "needs_reply" && (
          <div className="w-full md:w-56 shrink-0 flex md:flex-col gap-1 overflow-x-auto md:overflow-visible" aria-label="Email buckets">
            <Button
              type="button"
              variant="ghost"
              aria-pressed={selectedBucket === "ALL"}
              onClick={() => setSelectedBucket("ALL")}
              className={`min-h-[44px] shrink-0 justify-start rounded-full px-3 text-xs md:w-full ${selectedBucket === "ALL" ? "bg-foreground text-background hover:bg-foreground hover:text-background" : "hover:bg-muted/40 hover:text-foreground"}`}
            >
              <span>Show all</span>
              {needsReplyEmails.length > 0 && <span className="ml-auto tabular-nums">{needsReplyEmails.length}</span>}
            </Button>
            {BUCKETS.map((bucket) => (
              <Button
                key={bucket.key}
                type="button"
                variant="ghost"
                aria-pressed={selectedBucket === bucket.key}
                onClick={() => setSelectedBucket(bucket.key)}
                className={`min-h-[44px] shrink-0 justify-start rounded-full px-3 text-xs md:w-full ${selectedBucket === bucket.key ? "bg-foreground text-background hover:bg-foreground hover:text-background" : "hover:bg-muted/40 hover:text-foreground"}`}
              >
                {bucket.dot !== null && <span aria-hidden="true" data-bucket={bucket.key} className="bucket-dot h-2 w-2 shrink-0" />}
                <span>{bucket.label}</span>
                {bucket.key === "FYI" && (
                  <HeaderInfo label="FYI only" text="No reply needed — confirmations, receipts, cc's, notifications. Safe to skim or archive." />
                )}
                {(bucketCounts[bucket.key] > 0 || newByBucket[bucket.key] > 0) && (
                  <span className="ml-auto flex gap-1">
                    {bucketCounts[bucket.key] > 0 && <span className="tabular-nums">{bucketCounts[bucket.key]}</span>}
                    {newByBucket[bucket.key] > 0 && (
                      <span className={`font-medium tabular-nums ${selectedBucket === bucket.key ? "text-[#fbbf24]" : "text-[#b45309]"}`}>({newByBucket[bucket.key]})</span>
                    )}
                  </span>
                )}
              </Button>
            ))}
            {(dueFollowUps.length > 0 || showReminders) && (
              <>
                <div aria-hidden="true" className="self-stretch shrink-0 border-l border-border md:border-l-0 md:border-t md:my-2" />
                {dueFollowUps.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  aria-pressed={selectedBucket === "FOLLOWUPS"}
                  onClick={() => setSelectedBucket("FOLLOWUPS")}
                  className={`min-h-[44px] shrink-0 justify-start rounded-full px-3 text-xs md:w-full ${selectedBucket === "FOLLOWUPS" ? "bg-foreground text-background hover:bg-foreground hover:text-background" : "hover:bg-muted/40 hover:text-foreground"}`}
                >
                  <span>Follow-ups to approve</span>
                  <HeaderInfo label="Follow-ups to approve" text="Quotes you've sent, automatically chased at 7 and 21 days so you don't have to remember." />
                  <span className="ml-auto tabular-nums">{dueFollowUps.length}</span>
                </Button>
                )}
                {showReminders && (
                  <Button type="button" variant="ghost" aria-pressed={selectedBucket === "REMINDERS"}
                    onClick={() => setSelectedBucket("REMINDERS")}
                    className={`min-h-[44px] shrink-0 justify-start rounded-full px-3 text-xs md:w-full ${selectedBucket === "REMINDERS" ? "bg-foreground text-background hover:bg-foreground hover:text-background" : "hover:bg-muted/40 hover:text-foreground"}`}>
                    <span>Reminders</span>
                    <HeaderInfo label="Reminders" text="Threads you snoozed with 'Remind me.' They stay hidden here until their date, then return to Needs My Reply." />
                    {datedReminders.length > 0 && <span className="ml-auto tabular-nums">{datedReminders.length}</span>}
                  </Button>
                )}
              </>
            )}
          </div>
        )}
        <div className="flex-1 min-w-0 w-full space-y-4">
      {/* Search bar (non-archive tabs) */}
      {mainTab !== "archive" && (
        <div className="flex items-center gap-3 flex-wrap">
          <div className="relative flex-1 min-w-[180px] max-w-[320px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search emails..."
              className="rounded-xl pl-9 h-9 text-sm"
            />
          </div>
          {mainTab === "spam" && spamEmails.length > 0 && (
            <Button
              size="sm"
              variant="destructive"
              className="rounded-xl text-xs gap-1"
              onClick={() => setSpamDeleteAllOpen(true)}
            >
              <Trash2 size={12} /> Delete All Spam
            </Button>
          )}
        </div>
      )}

      {/* Archive filter bar */}
      {mainTab === "archive" && (
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-1 overflow-x-auto scrollbar-hide">
            {[
              { label: "Quoted", active: archiveFilterQuoted, toggle: () => setArchiveFilterQuoted((v) => !v) },
              {
                label: "Has Attachments",
                active: archiveFilterAttachments,
                toggle: () => setArchiveFilterAttachments((v) => !v),
              },
              { label: "Receipt", active: archiveFilterReceipt, toggle: () => setArchiveFilterReceipt((v) => !v) },
              { label: "Other", active: archiveFilterOther, toggle: () => setArchiveFilterOther((v) => !v) },
            ].map((pill) => (
              <button
                key={pill.label}
                onClick={pill.toggle}
                className={`px-3 py-1.5 rounded-full text-xs font-sans font-medium transition-colors whitespace-nowrap ${
                  pill.active
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted/60 text-muted-foreground hover:text-foreground hover:bg-muted"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
          <div className="relative flex-1 min-w-[180px] max-w-[320px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={archiveSearchQuery}
              onChange={(e) => setArchiveSearchQuery(e.target.value)}
              placeholder="Search archived emails..."
              className="rounded-xl pl-9 h-9 text-sm"
            />
          </div>
        </div>
      )}

      {/* Email list */}
      {mainTab === "needs_reply" && selectedBucket === "FOLLOWUPS" ? (
        <FollowUpList items={dueFollowUps} />
      ) : mainTab === "needs_reply" && selectedBucket === "REMINDERS" ? (
        <div className="space-y-6 font-sans">
          {[
            { title: "Reminders", rows: datedReminders },
            { title: "No date yet", rows: undatedWaiting.map((email) => ({ email, date: null as string | null })) },
          ].filter((group) => group.rows.length > 0).map((group) => (
            <section key={group.title} aria-label={group.title}>
              <h2 className="mb-2 text-sm font-semibold">{group.title}</h2>
              <div className="space-y-1">
                {group.rows.map(({ email, date }) => {
                  const rows = (email.thread_id ? threadEmailsMap.get(email.thread_id) || [email] : [email]).slice()
                    .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
                  const newest = rows[0];
                  const inbound = rows.find(isInboundMessage);
                  const outbound = rows.find((row) => (row as any).direction === "outbound");
                  const name = inbound?.from_name || inbound?.from_email || outbound?.to_recipients || "Unknown";
                  const due = date && !isReminderDormant(date, todayStr);
                  const days = date ? differenceInCalendarDays(parseISO(todayStr), parseISO(date)) : 0;
                  const label = date ? due ? days === 0 ? "Due today" : `Overdue ${days}d` : format(parseISO(date), "MMM d")
                    : newest.created_at ? format(parseISO(newest.created_at), "MMM d") : "";
                  return (
                    <button key={email.thread_id || email.id} type="button" onClick={() => handleOpenEmail(newest)}
                      className="flex min-h-[60px] w-full items-center gap-3 rounded-xl border px-4 py-3 text-left hover:bg-muted/40">
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{name}</span><span className="block truncate text-xs text-muted-foreground">{newest.subject}</span></span>
                      <span className={`shrink-0 text-xs ${due ? "text-destructive" : "text-muted-foreground"}`}>{label}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      ) : showHomeLanding ? (
        <div className="max-w-xl pt-16 pb-16 text-left">
          <h2 className="font-serif text-3xl md:text-4xl">Hi Abu.</h2>
          <AskBox
            threads={askThreads}
            followUpsToApprove={dueFollowUps.length}
            now={new Date(nowMs)}
            onOpen={(id) => {
              const target = needsReplyEmails.find((e) => e.id === id);
              if (target) handleOpenEmail(target);
            }}
            onGoBucket={(key) => setSelectedBucket(key)}
            onOpenChange={setAskOpen}
          />
          {askOpen ? null : totalNew > 0 ? (
            <div className="mt-6 max-w-xl font-sans text-sm">
              <p className="text-muted-foreground">
                {totalNew === 1 ? "1 thread has something new since you last looked." : `${totalNew} threads with something new since you last looked.`}
              </p>
              <div className="mt-6 space-y-2 text-left">
                {BUCKETS.filter((b) => newByBucket[b.key] > 0).map((b) => (
                  <button key={b.key} type="button" onClick={() => setSelectedBucket(b.key)} className="flex min-h-[44px] w-full items-center justify-between rounded-lg border px-4 py-2 hover:bg-muted/40">
                    <span>{newByBucket[b.key]} new in {b.label}</span>
                    <span className="font-medium">Open</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="mt-3 font-sans text-sm text-muted-foreground">Pick a bucket on the left, or search.</p>
          )}
        </div>
      ) : isLoading ? (
        <div className="text-muted-foreground text-sm font-sans py-8 text-center">Loading emails...</div>
      ) : displayedEmails.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <Mail size={32} className="mx-auto mb-2 opacity-50" />
          <p className="font-sans text-sm">
            {mainTab === "needs_reply"
              ? selectedBucket !== "ALL" && selectedBucket !== "HOME" && selectedBucket !== "FOLLOWUPS" && selectedBucket !== "REMINDERS" ? "Nothing in this bucket." : "No emails need your reply."
              : mainTab === "waiting"
                ? "No emails waiting on them."
                : mainTab === "spam"
                  ? "No spam emails."
                  : "No archived emails."}
          </p>
        </div>
      ) : (
        <div className="space-y-1">
          {/* Select All header */}
          <div className="flex items-center gap-3 px-4 py-2 border-b bg-muted/20 rounded-t-xl">
            <div className="flex items-center gap-2">
              <Checkbox
                checked={allVisibleSelected ? true : someVisibleSelected ? "indeterminate" : false}
                onCheckedChange={handleSelectAll}
                className="h-4 w-4"
              />
            </div>
            <span className="text-xs font-sans text-muted-foreground font-medium flex-1">
              {someVisibleSelected ? `${selectedIds.size} selected` : "Select all"}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="hidden md:inline-flex rounded-xl gap-1.5 text-xs h-8"
              onClick={handleRefresh}
              disabled={refreshing}
            >
              <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} /> Refresh
            </Button>
          </div>
          {displayedEmails.map((email) => {
            const threadCount = email.thread_id ? threadCountMap.get(email.thread_id) || 1 : 1;
            const threadSiblings = email.thread_id ? threadEmailsMap.get(email.thread_id) || [email] : [email];
            const anyUnread = threadSiblings.some((e) => e.is_read === false && isInboundMessage(e));
            const { auto, shown, waitHours, flagTitle, bucket, followUp } = getRowFlag(email);
            const showThreadBadge = mainTab !== "spam" && threadCount > 1;
            const showSnippets =
              (mainTab === "needs_reply" || mainTab === "waiting" || mainTab === "archive") &&
              getContributorCount(threadSiblings) >= 3;
            const shownMessages = showSnippets ? getShownContributorMessages(threadSiblings, 3) : [];
            const overflowNames = showSnippets ? getOverflowContributorFirstNames(threadSiblings, shownMessages) : [];
            return (
              <div
                key={email.id}
                className={`floating-card mb-0 cursor-pointer transition-colors ${anyUnread && mainTab === "needs_reply" ? "!bg-foreground/10 hover:!bg-foreground/20" : "hover:bg-muted/30"} ${selectedIds.has(email.id) ? "ring-2 ring-primary/50" : ""}`}
                onClick={() => handleOpenEmail(email)}
              >
                <div className="flex items-center gap-3">
                  {/* Unread dot + checkbox */}
                  <div className="flex items-center gap-2">
                    <div className="w-2 flex-shrink-0">
                      {anyUnread && mainTab === "needs_reply" && <div className="w-2 h-2 rounded-full bg-[#f59e0b]" />}
                    </div>
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelected(email.id);
                      }}
                    >
                      <Checkbox checked={selectedIds.has(email.id)} className="h-4 w-4" />
                    </div>
                  </div>
                  {/* Thread flag */}
                  <div className="w-5 flex-shrink-0 flex items-center justify-center">
                    {auto === "solid" ? (
                      <span title={flagTitle} className="text-destructive">
                        <Flag size={14} className="fill-current" />
                      </span>
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={(e) => toggleUrgent(e, email)}
                        className={`h-5 w-5 p-0 hover:bg-transparent hover:scale-110 transition-all ${shown === "solid" ? "text-destructive hover:text-destructive" : "text-muted-foreground hover:text-muted-foreground"} ${shown === "none" ? "opacity-0 hover:opacity-50" : ""}`}
                        title={flagTitle}
                        aria-label={flagTitle}
                      >
                        <Flag size={14} className={shown === "solid" ? "fill-current" : "fill-none"} />
                      </Button>
                    )}
                  </div>
                  {/* Content — sender on top, subject below */}
                  <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <span
                      className={`text-sm font-sans truncate ${anyUnread && mainTab === "needs_reply" ? "font-bold" : "font-medium"}`}
                    >
                      {displaySenderName(email.from_name, email.from_email)}
                    </span>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`text-xs font-sans truncate ${anyUnread && mainTab === "needs_reply" ? "font-medium text-foreground/80" : "text-muted-foreground"}`}
                      >
                        {email.subject}
                      </span>
                      {typeof (email as any).html_body === "string" &&
                        (email as any).html_body.includes("cid:") &&
                        parseAttachments(email.attachments).length === 0 && (
                          <span className="text-[10px] font-sans font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground shrink-0 whitespace-nowrap">
                            📎 image in Gmail
                          </span>
                        )}
                      {parseAttachments(email.attachments).length > 0 && (
                        <span className="text-[10px] font-sans font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground shrink-0 whitespace-nowrap">
                          📎 Attachment
                        </span>
                      )}
                    </div>
                    {showSnippets && (
                      <div className="mt-1.5 space-y-0.5">
                        {shownMessages.map((msg) => (
                          <div key={msg.id} className="text-xs font-sans text-muted-foreground truncate">
                            <span className="font-semibold text-foreground/80">
                              {extractFirstName(msg.from_name, msg.from_email)}:
                            </span>{" "}
                            {extractSnippet(msg.body, 65)}
                          </div>
                        ))}
                        {overflowNames.length > 0 && (
                          <div className="text-[11px] font-sans italic text-muted-foreground/80 truncate">
                            + {overflowNames.length} earlier in thread ({overflowNames.join(", ")})
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  {/* Archive tab: label pill */}
                  {mainTab === "archive" && email.label && (
                    <span className="text-[10px] font-sans font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground capitalize shrink-0">
                      {email.label}
                    </span>
                  )}
                  {/* Auto-ack pill (needs_reply tab only) */}
                  {mainTab === "needs_reply" && email.holding_sent_at && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-sans font-medium px-2 py-0.5 rounded-full shrink-0 auto-ack-pill">
                      <CheckCircle size={10} />
                      Auto-ack sent
                    </span>
                  )}
                  {/* Not Spam button (spam tab only) */}
                  {mainTab === "spam" && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="rounded-xl text-[10px] h-7 gap-1 shrink-0"
                      onClick={(e) => handleNotSpam(e, email.id)}
                    >
                      <ShieldOff size={10} /> Not Spam
                    </Button>
                  )}
                  {/* Right-side stack: msgs badge on top, timestamp below */}
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {showThreadBadge && (
                      <span className="text-[10px] font-sans font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground whitespace-nowrap">
                        {threadCount} msgs
                      </span>
                    )}
                    {/* Timestamp — outbound emails show approved_sent_at (reply sent time); needs_reply uses original_sent_at (when customer sent); inbound fallback created_at */}
                    <span className="text-xs text-muted-foreground font-sans whitespace-nowrap">
                      {formatTime(
                        (email as any).approved_sent_at && (email as any).direction === "outbound"
                          ? (email as any).approved_sent_at
                          : mainTab === "needs_reply"
                            ? (email as any).original_sent_at || email.created_at
                            : email.created_at,
                      )}
                    </span>
                    {mainTab === "needs_reply" && auto !== "none" && (
                      <span className={`text-[10px] font-sans whitespace-nowrap ${auto === "solid" ? "text-destructive" : "text-muted-foreground"}`}>
                        {followUp ? FOLLOW_UP_LABEL : `Waiting ${formatWait(waitHours)}`}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

        </div>
      </div>

      {/* Bulk action bar */}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 bg-card border shadow-lg rounded-xl px-4 py-3 flex items-center gap-3 flex-wrap">
          <span className="text-sm font-sans font-medium">✓ {selectedIds.size} selected</span>
          <Button size="sm" variant="outline" className="rounded-xl text-xs gap-1" onClick={bulkArchive}>
            <Archive size={12} /> Archive
          </Button>
          <Button size="sm" variant="outline" className="rounded-xl text-xs gap-1" onClick={bulkToggleUrgent}>
            <Flag size={12} /> Flag
          </Button>
          <Button
            size="sm"
            variant="destructive"
            className="rounded-xl text-xs gap-1"
            onClick={() => setDeleteConfirmOpen(true)}
          >
            <Trash2 size={12} /> Delete
          </Button>
          <button
            className="text-xs text-muted-foreground hover:text-foreground font-sans underline"
            onClick={() => setSelectedIds(new Set())}
          >
            Clear
          </button>
        </div>
      )}

      {/* Delete Confirmation */}
      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete selected email(s)?</AlertDialogTitle>
            <AlertDialogDescription>Emails will be moved to Trash.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={bulkDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Spam Delete All Confirmation */}
      <AlertDialog open={spamDeleteAllOpen} onOpenChange={setSpamDeleteAllOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete all spam emails?</AlertDialogTitle>
            <AlertDialogDescription>
              This cannot be undone. All {spamEmails.length} spam emails will be deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteAllSpam}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete All
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Archive Label Prompt */}
      <Dialog
        open={archiveLabelOpen}
        onOpenChange={(open) => {
          if (!open) {
            setArchiveLabelOpen(false);
            setArchiveLabelTargetIds([]);
          }
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-serif">Label before archiving?</DialogTitle>
          </DialogHeader>
          <div className="flex items-center gap-3 justify-center py-4">
            <Button
              variant="outline"
              className="rounded-xl"
              onClick={() => archiveWithLabel(archiveLabelTargetIds, "receipt")}
            >
              Receipt
            </Button>
            <Button
              variant="outline"
              className="rounded-xl"
              onClick={() => archiveWithLabel(archiveLabelTargetIds, "other")}
            >
              Other
            </Button>
            <Button
              variant="ghost"
              className="rounded-xl"
              onClick={() => archiveWithLabel(archiveLabelTargetIds, null)}
            >
              Skip
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Thread View */}
      <ThreadView
        email={openEmail}
        onClose={() => {
          setThreadEmail(null);
          setCrossThreadBack(null);
        }}
        onOpenDraft={(e) => {
          setThreadEmail(null);
          setTimeout(() => setDraftEmail(e), 150);
        }}
        onNavigateToEmail={navigateToEmailById}
        onArchive={(email) => initiateArchive([email.id])}
        onUnarchive={handleUnarchive}
        onDelete={handleDeleteFromDetail}
        onUpdateLabel={handleUpdateLabel}
        bucket={mainTab === "needs_reply" ? threadBucket : undefined}
        onMoveToBucket={mainTab === "needs_reply" ? handleMoveToBucket : undefined}
        flag={mainTab === "needs_reply" && panelFlag ? {
          state: panelFlag.shown,
          auto: panelFlag.auto,
          waitText: panelFlag.auto !== "none" ? formatWait(panelFlag.waitHours) : null,
          manual: panelFlag.anyUrgent,
          clickable: panelFlag.auto !== "solid",
          label: panelFlag.followUp ? FOLLOW_UP_LABEL : undefined,
        } : undefined}
        onToggleFlag={mainTab === "needs_reply" && panelFlag && panelRow ? () => toggleThreadFlag(panelRow) : undefined}
        crossThreadBack={crossThreadBack}
        onCaptureCrossThreadBack={(current) =>
          setCrossThreadBack({ id: current.id, subject: current.subject || "(no subject)" })
        }
        onClearCrossThreadBack={() => setCrossThreadBack(null)}
        onMoveToWaiting={async (email) => {
          // Archive older same-thread emails that are also in Waiting
          if (email.thread_id) {
            await supabase
              .from("emails")
              .update({ status: "resolved" } as any)
              .eq("thread_id", email.thread_id)
              .eq("status", "waiting")
              .neq("id", email.id);
          }
          await supabase
            .from("emails")
            .update({ status: "waiting" } as any)
            .eq("id", email.id);
          queryClient.invalidateQueries({ queryKey: ["emails"] });
          queryClient.invalidateQueries({ queryKey: ["all-emails"] });
          setThreadEmail(null);
          toast.success("Moved to Waiting on Them");
        }}
      />

      {/* Draft Editor */}
      <DraftEditor email={draftEmail} onClose={() => setDraftEmail(null)} onNavigateToEmail={navigateToEmailById} />

      {/* Compose Dialog */}
      <Dialog open={composeOpen} onOpenChange={setComposeOpen}>
        <DialogContent
          className="w-full max-w-none"
          style={{
            width: 600,
            minWidth: 400,
            minHeight: 400,
            height: "90vh",
            maxHeight: "90vh",
            display: "flex",
            flexDirection: "column",
            resize: "both",
            overflow: "hidden",
          }}
        >
          <DialogHeader className="shrink-0">
            <DialogTitle className="font-serif">Compose Email</DialogTitle>
          </DialogHeader>
          <div className="flex flex-1 min-h-0 flex-col overflow-hidden" {...({ autoComplete: "off" } as any)}>
            <div className="space-y-3 shrink-0">
              <div className="relative">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-sans text-muted-foreground">To</label>
                    {!showCcField && (
                      <button
                        onClick={() => setShowCcField(true)}
                        className="text-[10px] font-sans text-muted-foreground hover:text-foreground transition-colors px-1.5 py-0.5 rounded border border-dashed border-muted-foreground/30 hover:border-muted-foreground/60"
                      >
                        CC
                      </button>
                    )}
                  </div>
                  <button
                    onClick={() => setContactsOpen(true)}
                    className="text-[10px] font-sans text-primary hover:underline flex items-center gap-0.5"
                  >
                    <BookUser size={10} /> Manage Contacts
                  </button>
                </div>
                <Input
                  name="compose-to-field"
                  autoComplete="off"
                  value={composeTo}
                  onChange={(e) => handleToChange(e.target.value)}
                  onBlur={() => setTimeout(() => setShowToSuggestions(false), 200)}
                  placeholder="email@example.com"
                  className="rounded-xl"
                />
                {showToSuggestions && toSuggestions.length > 0 && (
                  <div className="absolute z-50 w-full mt-1 bg-card border rounded-xl shadow-lg max-h-40 overflow-y-auto">
                    {toSuggestions.map((s, i) => (
                      <button
                        key={i}
                        className="w-full text-left px-3 py-2 text-sm font-sans hover:bg-muted/50 transition-colors"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          selectToSuggestion(s.email);
                        }}
                      >
                        {s.name ? (
                          <>
                            <span className="font-medium">{s.name}</span>{" "}
                            <span className="text-muted-foreground">&lt;{s.email}&gt;</span>
                          </>
                        ) : (
                          s.email
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {showCcField && (
                <>
                  <div className="relative">
                    <label className="text-xs font-sans text-muted-foreground">CC</label>
                    <Input
                      ref={composeCcRef}
                      name="compose-cc-recipient-copy"
                      autoComplete="new-password"
                      data-lpignore="true"
                      data-1p-ignore
                      value={composeCc}
                      onChange={(e) => {
                        e.stopPropagation();
                        handleCcChange(e.target.value);
                      }}
                      onBlur={() => setTimeout(() => setShowCcSuggestions(false), 200)}
                      placeholder="cc@example.com"
                      className="rounded-xl"
                    />
                    {showCcSuggestions && ccSuggestions.length > 0 && (
                      <div className="absolute z-50 w-full mt-1 bg-card border rounded-xl shadow-lg max-h-40 overflow-y-auto">
                        {ccSuggestions.map((s, i) => (
                          <button
                            key={i}
                            className="w-full text-left px-3 py-2 text-sm font-sans hover:bg-muted/50 transition-colors"
                            onMouseDown={() => selectCcSuggestion(s.email)}
                          >
                            {s.name ? (
                              <>
                                <span className="font-medium">{s.name}</span>{" "}
                                <span className="text-muted-foreground">&lt;{s.email}&gt;</span>
                              </>
                            ) : (
                              s.email
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="text-xs font-sans text-muted-foreground">BCC</label>
                    <Input
                      ref={composeBccRef}
                      name="compose-bcc-recipient-hidden"
                      autoComplete="new-password"
                      data-lpignore="true"
                      data-1p-ignore
                      value={composeBcc}
                      onChange={(e) => {
                        e.stopPropagation();
                        setComposeBcc(e.target.value);
                      }}
                      placeholder="bcc@example.com"
                      className="rounded-xl"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="text-xs font-sans text-muted-foreground">Subject</label>
                <Input
                  value={composeSubject}
                  onChange={(e) => setComposeSubject(e.target.value)}
                  className="rounded-xl"
                />
              </div>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden py-3">
              <div className="mb-1">
                <TemplateShortcuts
                  editorRef={composeBodyRef}
                  setSubject={setComposeSubject}
                  currentSubject={composeSubject}
                />
              </div>
              <label className="text-xs font-sans text-muted-foreground">Body</label>
              <FormattingToolbar />
              <div
                ref={composeBodyRef}
                contentEditable
                suppressContentEditableWarning
                className="text-sm font-sans rounded-xl border bg-background p-3 min-h-[260px] flex-1 overflow-y-auto focus:outline-none focus:ring-2 focus:ring-ring email-html-content max-w-none"
                dangerouslySetInnerHTML={{ __html: composeBody }}
              />
            </div>
            <div className="shrink-0 border-t bg-background pt-3">
              <AttachmentPicker files={composeAttachments} onChange={setComposeAttachments} />
            </div>
          </div>
          <DialogFooter className="shrink-0 border-t bg-background pt-3">
            <Button
              variant="ghost"
              onClick={() => {
                setComposeOpen(false);
                setComposeAttachments([]);
              }}
              className="rounded-xl"
            >
              Cancel
            </Button>
            <Button className="rounded-xl gap-1" onClick={handleComposeSend} disabled={sending === "compose"}>
              <Send size={14} /> Send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manage Contacts Dialog */}
      <Dialog open={contactsOpen} onOpenChange={setContactsOpen}>
        <DialogContent className="max-w-md" style={{ maxHeight: "80vh", display: "flex", flexDirection: "column" }}>
          <DialogHeader className="shrink-0">
            <DialogTitle className="font-serif">Manage Contacts</DialogTitle>
            <DialogDescription className="text-sm font-sans">
              Add or remove email contacts for autocomplete.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 overflow-y-auto flex-1 min-h-0">
            <div className="flex gap-2">
              <Input
                placeholder="Name"
                value={newContactName}
                onChange={(e) => setNewContactName(e.target.value)}
                className="rounded-xl flex-1"
              />
              <Input
                placeholder="Email"
                value={newContactEmail}
                onChange={(e) => setNewContactEmail(e.target.value)}
                className="rounded-xl flex-1"
              />
              <Button size="sm" className="rounded-xl shrink-0" onClick={addContact} disabled={!newContactEmail.trim()}>
                <Plus size={14} />
              </Button>
            </div>
            <div className="space-y-1">
              {contacts.length === 0 && <p className="text-sm text-muted-foreground font-sans">No contacts yet.</p>}
              {contacts.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between p-2 rounded-lg hover:bg-muted/30 text-sm font-sans"
                >
                  <div>
                    {c.name && <span className="font-medium mr-2">{c.name}</span>}
                    <span className="text-muted-foreground">{c.email}</span>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                    onClick={() => deleteContact(c.id)}
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
