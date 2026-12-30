import React, { useState, useRef, useEffect } from "react";
import { Email } from "@/lib/emailData";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ThreadSummaryCard } from "@/components/inbox/ThreadSummaryCard";
import { Sheet, SheetContent, SheetHeader } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import {
  Archive,
  FileText,
  Paperclip,
  ExternalLink,
  CheckCircle,
  Reply,
  Trash2,
  BookCheck,
  ArrowRightLeft,
  ArrowLeft,
  MoreHorizontal,
  ChevronDown,
  ChevronRight,
  Tag,
  Check,
  Flag,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { AlertBanners } from "./AlertBanners";
import {
  displaySenderName,
  stripN8nFooter,
  formatEmailBodyAsHtml,
  formatTimeFull,
  parseAttachments,
  threadAttachments,
  attachmentLinkProps,
} from "./InboxHelpers";
import { format, parseISO } from "date-fns";
import { RemindMeMenu } from "./RemindMeMenu";
import { getThreadReminder, setThreadReminder } from "@/lib/reminders";
import { extractFirstName, isInboundMessage } from "@/lib/threadHelpers";
import { messageGist, splitThread } from "@/lib/threadGist";
import { BUCKETS, type BucketKey } from "@/lib/buckets";

interface ThreadViewProps {
  email: Email | null;
  onClose: () => void;
  onOpenDraft: (email: Email) => void;
  onNavigateToEmail: (id: string) => void;
  onArchive?: (email: Email) => void;
  onUnarchive?: (email: Email) => void;
  onDelete?: (email: Email) => void;
  onUpdateLabel?: (emailId: string, label: string | null) => void;
  onMoveToWaiting?: (email: Email) => void;
  bucket?: BucketKey;
  onMoveToBucket?: (email: Email, bucket: BucketKey) => void;
  flag?: { state: "none" | "hollow" | "solid"; auto: "none" | "hollow" | "solid"; waitText: string | null; manual: boolean; clickable: boolean; label?: string };
  onToggleFlag?: () => void;
  crossThreadBack?: { id: string; subject: string } | null;
  onCaptureCrossThreadBack?: (current: Email) => void;
  onClearCrossThreadBack?: () => void;
}

export function ThreadView({
  email,
  onClose,
  onOpenDraft,
  onNavigateToEmail,
  onArchive,
  onUnarchive,
  onDelete,
  onUpdateLabel,
  onMoveToWaiting,
  bucket,
  onMoveToBucket,
  flag,
  onToggleFlag,
  crossThreadBack,
  onCaptureCrossThreadBack,
  onClearCrossThreadBack,
}: ThreadViewProps) {
  const queryClient = useQueryClient();
  const [markingQuoted, setMarkingQuoted] = useState(false);
  const [showAllAttachments, setShowAllAttachments] = useState(false);
  const [earlierExpanded, setEarlierExpanded] = useState(false);
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [collapsedMessages, setCollapsedMessages] = useState<{ [key: string]: boolean }>({});

  const threadId = email?.thread_id ?? null;

  const { data: threadCount = 0 } = useQuery({
    queryKey: ["thread-message-count", threadId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("emails")
        .select("id,status")
        .eq("thread_id", threadId as string);
      if (error) return 0;
      return (data || []).filter((r: any) => r.status !== "deleted" && r.status !== "spam").length;
    },
    enabled: !!threadId,
    staleTime: 60 * 1000,
  });

  const { data: allThreadMessages = [] } = useQuery({
    queryKey: ["thread-messages", threadId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("emails")
        .select("*")
        .eq("thread_id", threadId as string)
        .order("created_at", { ascending: true });
      if (error) return [];
      return data || [];
    },
    enabled: !!threadId,
    staleTime: 60 * 1000,
  });

  const originalEmailIdRef = useRef<string | null>(null);
  const lastThreadIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!email) {
      originalEmailIdRef.current = null;
      lastThreadIdRef.current = null;
      return;
    }
    const tid = email.thread_id ?? email.id;
    if (lastThreadIdRef.current !== tid) {
      lastThreadIdRef.current = tid;
      originalEmailIdRef.current = email.id;
    }
  }, [email?.id, email?.thread_id]);

  useEffect(() => {
    setShowAllAttachments(false);
    setEarlierExpanded(false);
    setExpandedRows({});
  }, [email?.id]);

  if (!email) return null;

  const threadMessages = allThreadMessages
    .filter((r) => r.status !== "deleted" && r.status !== "spam")
    .slice()
    .sort(
      (a: any, b: any) =>
        new Date(a.original_sent_at || a.created_at || 0).getTime() -
        new Date(b.original_sent_at || b.created_at || 0).getTime()
    );
  const reminder = getThreadReminder(threadId ? allThreadMessages : [email]);
  const changeReminder = async (date: string | null) => {
    if (!(await setThreadReminder(email, date))) { toast.error("Couldn't save the reminder"); return; }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["emails"] }),
      queryClient.invalidateQueries({ queryKey: ["thread-messages", threadId] }),
      queryClient.invalidateQueries({ queryKey: ["inbox_counts"] }),
    ]);
    toast.success(date ? `Reminder set for ${format(parseISO(date), "MMM d")}` : "Reminder cleared");
  };

  const isViewingOlderMessage =
    !!originalEmailIdRef.current && originalEmailIdRef.current !== email.id && threadCount > 1;

  const atts = threadAttachments(threadMessages.length > 0 ? threadMessages : [email]);
  const hasDraft = !!email.draft_response;
  const isResolved = email.status === "resolved" || email.status === "approved_sent";
  const isMultiMessageThread = threadCount >= 2;

  const handleArchive = () => {
    if (onArchive) {
      onClose();
      onArchive(email);
    }
  };

  const handleDelete = () => {
    if (onDelete) {
      onDelete(email);
    }
  };

  const handleMarkAsQuoted = async () => {
    setMarkingQuoted(true);
    try {
      await supabase
        .from("emails")
        .update({ quoted_at: new Date().toISOString() } as any)
        .eq("id", email.id);
      await queryClient.invalidateQueries({ queryKey: ["emails"] });
      toast.success("Marked as quoted");
    } catch {
      toast.error("Failed to mark as quoted");
    }
    setMarkingQuoted(false);
  };

  const labelOptions = [
    { value: "artwork", label: "Artwork" },
    { value: "shipping", label: "Shipping" },
    { value: "biz", label: "Biz" },
    { value: "receipt", label: "Receipt" },
    { value: "vendor", label: "Vendor" },
    { value: null, label: "Clear" },
  ];

  const quotedAt = (email as any).quoted_at;
  const visibleAtts = showAllAttachments || atts.length <= 4 ? atts : atts.slice(0, 3);
  const hiddenCount = atts.length - visibleAtts.length;

  const showWaitingItem =
    !isResolved && !!onMoveToWaiting && email.status !== "approved_sent" && email.status !== "waiting";
  const showArchiveItem = (!isResolved || email.status === "approved_sent") && !!onArchive;
  const showDeleteItem = !!onDelete;
  const showMoveItem = !!onMoveToBucket && !!bucket;
  const hasOverflow = showWaitingItem || showDeleteItem;

  const toggleMessageCollapse = (msgId: string) => {
    setCollapsedMessages((prev) => ({
      ...prev,
      [msgId]: !prev[msgId],
    }));
  };

  const renderMessageBody = (msg: any) => {
    const isOutbound = msg.direction === "outbound";
    const displayBody = isOutbound && msg.draft_response ? msg.draft_response : msg.body;

    if (displayBody && displayBody.trim()) {
      return (
        <div
          className="text-sm font-sans email-html-content max-w-none text-foreground"
          dangerouslySetInnerHTML={{ __html: formatEmailBodyAsHtml(stripN8nFooter(displayBody)) }}
        />
      );
    }
    if (msg.html_body) {
      return (
        <iframe
          srcDoc={msg.html_body}
          title="Email content"
          className="w-full bg-white rounded-md border min-h-[200px]"
          sandbox="allow-same-origin"
          style={{ border: "none" }}
          onLoad={(e) => {
            const iframe = e.currentTarget;
            if (iframe.contentDocument?.body) {
              iframe.style.height = iframe.contentDocument.body.scrollHeight + 32 + "px";
            }
          }}
        />
      );
    }
    return <div className="text-sm font-sans text-muted-foreground italic">No content available</div>;
  };

  const renderMessageSection = (msg: any, isLatest: boolean = false) => {
    const isOutbound = msg.direction === "outbound";
    const isCollapsed = isLatest ? !!collapsedMessages[msg.id] : collapsedMessages[msg.id] !== false;
    const msgAtts = parseAttachments(msg.attachments);
    const headerLabel = isOutbound ? "You replied" : "Email";
    const inbound = isInboundMessage(msg);
    const isUnread = inbound && msg.is_read === false;

    return (
      <div
        key={msg.id}
        className={`rounded-lg overflow-hidden border ${
          isUnread
            ? "bg-[#f59e0b]/10 hover:bg-[#f59e0b]/15 border-l-[4px] border-l-[#f59e0b]"
            : isOutbound
              ? "bg-background border-l-2 border-l-[#c5c0b5]"
              : "bg-background border-border"
        }`}
      >
        {/* Message Header (Collapsible) */}
        <button
          onClick={() => toggleMessageCollapse(msg.id)}
          className={`w-full px-4 py-3 text-left flex items-center justify-between gap-2 border-b transition-colors ${
            isUnread ? "hover:bg-[#f59e0b]/15" : "hover:bg-muted/30"
          }`}
        >
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              {isUnread && <span className="inline-block w-2 h-2 rounded-full bg-[#f59e0b] shrink-0" />}
              <p className={`text-sm ${isUnread ? "font-bold text-foreground" : "font-medium text-foreground"}`}>
                {headerLabel === "You replied"
                  ? "Abu Mathew Abraham"
                  : displaySenderName(msg.from_name, msg.from_email)}
              </p>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {isOutbound
                ? `to ${msg.to_recipients || msg.to_email_all || msg.from_email}`
                : `from ${msg.from_email}`}
            </p>
            <p className="text-xs text-muted-foreground">
              {formatTimeFull(
                (msg as any).approved_sent_at && msg.direction === "outbound"
                  ? (msg as any).approved_sent_at
                  : (msg as any).original_sent_at || msg.created_at,
              )}
            </p>
          </div>
          <div className="flex-shrink-0">{isCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}</div>
        </button>

        {/* Message Content (Collapsible) */}
        {!isCollapsed && (
          <div className={`px-4 py-3 ${isUnread ? "bg-[#f59e0b]/10" : "bg-background"}`}>
            {/* Message body */}
            <div className="mb-3">{renderMessageBody(msg)}</div>

            {/* Attachments */}
            {msgAtts.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap mt-3 pt-3 border-t">
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground font-sans shrink-0">
                  <Paperclip size={11} /> Attachments
                </span>
                {msgAtts.map((att: any, i: number) => {

                  return (
                    <a
                      key={i}
                      {...attachmentLinkProps(att)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-muted/60 hover:bg-muted border text-[11px] font-sans text-foreground max-w-[140px] truncate transition-colors"
                      title={att.name || "Attachment"}
                    >
                      <span className="truncate">{att.name || "Attachment"}</span>
                    </a>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const { full, earlier, unreadCount } = splitThread(threadMessages);

  return (
    <Sheet open={!!email} onOpenChange={() => onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-[55vw] p-0 flex flex-col h-full overflow-hidden">
        {/* ACTION BUTTONS (PINNED TOP) */}
        <div className="px-5 py-3 border-b flex items-center gap-2 flex-wrap shrink-0">
          <div className="flex items-center gap-2">
            {email.thread_id && (
              <a
                href={`https://mail.google.com/mail/u/0/#all/${email.thread_id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-red-300 text-red-600 text-[11px] font-medium hover:bg-red-50 transition-colors"
              >
                <ExternalLink size={14} />
                Gmail
              </a>
            )}
            {isResolved && (
              <Badge variant="secondary" className="bg-muted text-muted-foreground text-xs px-3 py-1">
                <CheckCircle size={12} className="mr-1" />
                {email.status === "approved_sent" ? "Sent" : "Resolved"}
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-2 ml-auto">
            {hasDraft && (
              <Button
                size="sm"
                variant="default"
                className="rounded-xl gap-1 text-xs h-8"
                onClick={() => {
                  onClose();
                  setTimeout(() => onOpenDraft(email), 150);
                }}
              >
                <FileText size={12} /> View Draft →
              </Button>
            )}
            <Button
              size="sm"
              className="rounded-xl gap-1 text-xs h-8 bg-primary hover:bg-primary/90 text-primary-foreground"
              onClick={() => {
                onClose();
                setTimeout(() => onOpenDraft(email), 150);
              }}
            >
              <Reply size={12} /> Reply
            </Button>
            {hasOverflow && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" className="rounded-xl text-xs h-8 px-2" aria-label="More actions">
                    <MoreHorizontal size={14} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  {showWaitingItem && (
                    <DropdownMenuItem
                      onClick={() => {
                        onMoveToWaiting!(email);
                        onClose();
                      }}
                    >
                      <ArrowRightLeft size={12} className="mr-2" /> Waiting on Them
                    </DropdownMenuItem>
                  )}
                  {showDeleteItem && (
                    <DropdownMenuItem onClick={handleDelete} className="text-destructive focus:text-destructive">
                      <Trash2 size={12} className="mr-2" /> Delete
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        {(
          <div className="px-5 py-2 border-b flex items-center gap-2 flex-wrap shrink-0">
            {showMoveItem && (
              <div className="inline-flex items-center gap-2 rounded-md bg-muted px-3 py-1 text-xs font-semibold text-foreground">
                {BUCKETS.find((item) => item.key === bucket)?.dot !== null && (
                  <span aria-hidden="true" data-bucket={bucket} className="bucket-dot h-2 w-2 shrink-0" />
                )}
                {BUCKETS.find((item) => item.key === bucket)?.label}
              </div>
            )}
            {showMoveItem && flag && (
              flag.clickable ? (
                <button
                  type="button"
                  onClick={onToggleFlag}
                  title={flag.state === "solid" ? "Click to remove flag" : "Click to flag"}
                  className={`rounded-md px-3 py-1 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${flag.state === "solid" ? "text-destructive bg-destructive/10 hover:bg-destructive/20" : "text-muted-foreground bg-muted/50 hover:bg-muted"}`}
                >
                  <Flag size={12} className={flag.state === "solid" ? "fill-current" : "fill-none"} />
                  {flag.label
                    ? flag.label
                    : flag.state === "none"
                    ? "Flag"
                    : flag.state === "hollow"
                      ? `Waiting ${flag.waitText}`
                      : flag.auto === "solid"
                        ? `Waiting ${flag.waitText}`
                        : flag.waitText
                          ? `Flagged · Waiting ${flag.waitText}`
                          : "Flagged"}
                </button>
              ) : (
                <span
                  title="Overdue"
                  className={`rounded-md px-3 py-1 text-xs font-semibold inline-flex items-center gap-1.5 ${flag.state === "solid" ? "text-destructive bg-destructive/10" : "text-muted-foreground bg-muted/50"}`}
                >
                  <Flag size={12} className={flag.state === "solid" ? "fill-current" : "fill-none"} />
                  {flag.label
                    ? flag.label
                    : flag.state === "none"
                    ? "Flag"
                    : flag.state === "hollow"
                      ? `Waiting ${flag.waitText}`
                      : flag.auto === "solid"
                        ? `Waiting ${flag.waitText}`
                        : flag.waitText
                          ? `Flagged · Waiting ${flag.waitText}`
                          : "Flagged"}
                </span>
              )
            )}
            <div className="ml-auto flex items-center gap-2">
              {reminder && (
                <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs">
                  Reminder {format(parseISO(reminder), "MMM d")}
                  <button type="button" aria-label="Clear reminder" onClick={() => changeReminder(null)} className="rounded p-1 hover:bg-muted/60"><X size={12} /></button>
                </span>
              )}
              <RemindMeMenu value={reminder} onChange={changeReminder} />
              {showMoveItem && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="outline" className="rounded-xl gap-1 text-xs h-9">
                      <Tag size={12} /> Move <ChevronDown size={12} />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    {BUCKETS.map((item) => (
                      <DropdownMenuItem
                        key={item.key}
                        onClick={() => {
                          if (item.key !== bucket) onMoveToBucket!(email, item.key);
                        }}
                      >
                        {item.dot !== null ? (
                          <span aria-hidden="true" data-bucket={item.key} className="bucket-dot h-2 w-2 shrink-0" />
                        ) : (
                          <span aria-hidden="true" className="h-2 w-2 shrink-0" />
                        )}
                        <span className="flex-1">{item.label}</span>
                        {item.key === bucket && <Check size={14} className="ml-auto" />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {showArchiveItem && (
                <Button size="sm" variant="outline" className="rounded-xl gap-1 text-xs h-9" onClick={handleArchive}>
                  <Archive size={12} /> Archive
                </Button>
              )}
              {email.status === "resolved" && onUnarchive && (
                <Button size="sm" variant="outline" className="rounded-xl gap-1 text-xs h-9" onClick={() => onUnarchive(email)}>
                  <ArrowLeft size={12} /> Move back to inbox
                </Button>
              )}
            </div>
          </div>
        )}

        {/* ATTACHMENTS (PINNED TOP): every file in the conversation, newest first */}
        {atts.length > 0 && (
          <div className="px-5 py-2.5 border-b flex items-center gap-2 flex-wrap shrink-0">
            <span className="inline-flex items-center gap-1.5 text-sm font-sans font-semibold text-foreground">
              <Paperclip size={15} />
              {atts.length} {atts.length === 1 ? "attachment" : "attachments"}
            </span>
            {visibleAtts.map((att: any, i: number) => (
              <a
                key={`${att.gmail_id || ""}-${att.name || ""}-${i}`}
                {...attachmentLinkProps(att)}
                target="_blank"
                rel="noopener noreferrer"
                title={att.name || "Attachment"}
                className="inline-flex items-center gap-1.5 max-w-full px-3 py-1.5 rounded-md bg-primary/10 hover:bg-primary/20 border border-primary/40 text-primary text-xs font-sans font-semibold transition-colors"
              >
                <FileText size={15} className="shrink-0" />
                <span className="truncate max-w-[220px]">{att.name || "Attachment"}</span>
                <ExternalLink size={13} className="shrink-0" />
              </a>
            ))}
            {hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => setShowAllAttachments(true)}
                className="text-xs font-sans font-semibold text-primary hover:underline px-1"
              >
                Show {hiddenCount} more
              </button>
            )}
          </div>
        )}

        {/* ALERT BANNERS & LABELS */}
        <div className="px-5 pt-3 pb-3 border-b shrink-0 space-y-2">
          {isViewingOlderMessage && (
            <div
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-sans"
              style={{ backgroundColor: "#FFF7ED", border: "1px solid #FED7AA" }}
            >
              <span className="flex-1" style={{ color: "#92400E" }}>
                Viewing an older message in this thread
              </span>
              <button
                type="button"
                onClick={() => {
                  const latestId = originalEmailIdRef.current;
                  if (latestId) onNavigateToEmail(latestId);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md whitespace-nowrap"
                style={{ color: "#92400E" }}
              >
                <ArrowLeft size={11} /> Back to latest
              </button>
            </div>
          )}

          {!isViewingOlderMessage && crossThreadBack && crossThreadBack.id !== email.id && (
            <div
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-sans"
              style={{ backgroundColor: "#FFF7ED", border: "1px solid #FED7AA" }}
            >
              <span className="flex-1" style={{ color: "#92400E" }}>
                Viewing related email
              </span>
              <button
                type="button"
                onClick={() => {
                  const backId = crossThreadBack.id;
                  onClearCrossThreadBack?.();
                  onNavigateToEmail(backId);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md whitespace-nowrap"
                style={{ color: "#92400E" }}
                title={crossThreadBack.subject}
              >
                <ArrowLeft size={11} /> Back to{" "}
                {crossThreadBack.subject.length > 40
                  ? crossThreadBack.subject.slice(0, 40) + "…"
                  : crossThreadBack.subject}
              </button>
            </div>
          )}

          {email.status === "resolved" && onUpdateLabel && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-sans text-muted-foreground font-medium">Label:</span>
              {labelOptions.map((opt) => (
                <button
                  key={opt.value || "clear"}
                  onClick={() => onUpdateLabel(email.id, opt.value)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-sans font-medium transition-colors ${
                    email.label === opt.value
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted/60 text-muted-foreground hover:text-foreground hover:bg-muted"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* MAIN CONTENT: LATEST-FIRST LAYOUT */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {/* SUBJECT TITLE (SCROLLS) */}
          <h1 className="text-2xl font-serif font-medium text-foreground leading-tight mb-3">{email.subject}</h1>

          {/* THREAD CONTEXT (SCROLLS) */}
          {isMultiMessageThread && (
            <div className="mb-4 pb-4 border-b">
              <p className="text-xs font-medium text-muted-foreground uppercase mb-2">Thread context</p>
              <ThreadSummaryCard threadId={email.thread_id} messageCount={threadCount} />
            </div>
          )}

          <div className="space-y-4">
            {earlier.length > 0 && (
              <div className="border rounded-lg overflow-hidden">
                <button
                  type="button"
                  onClick={() => setEarlierExpanded((expanded) => !expanded)}
                  className="w-full px-4 py-3 bg-background hover:bg-muted/30 flex items-center justify-between gap-2 transition-colors"
                >
                  <span className="text-sm font-medium text-foreground">
                    Earlier in this thread — {earlier.length} message{earlier.length === 1 ? "" : "s"}, oldest first
                  </span>
                  <div className="flex-shrink-0">
                    {earlierExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  </div>
                </button>

                {earlierExpanded && (
                  <div className="border-t">
                    {earlier.map((msg: any) => {
                      const inbound = isInboundMessage(msg);
                      const borderColor = inbound ? "#1d3f61" : "#4a4740";
                      const time = inbound
                        ? msg.original_sent_at || msg.created_at
                        : msg.approved_sent_at || msg.original_sent_at || msg.created_at;
                      const msgAtts = parseAttachments(msg.attachments);
                      return (
                        <div key={msg.id}>
                          <button
                            type="button"
                            onClick={() => setExpandedRows((rows) => ({ ...rows, [msg.id]: !rows[msg.id] }))}
                            className="w-full flex items-center gap-3 px-3 py-2 text-sm hover:bg-muted/30 text-left border-l-4"
                            style={{ borderLeftColor: borderColor }}
                          >
                            <span
                              className="w-28 shrink-0 font-semibold truncate"
                              style={{ color: borderColor }}
                            >
                              {inbound ? `${extractFirstName(msg.from_name, msg.from_email)} wrote` : "You wrote"}
                            </span>
                            <span className="flex-1 min-w-0 truncate text-muted-foreground">{messageGist(msg)}</span>
                            {msgAtts.length > 0 && (
                              <span
                                title={msgAtts.map((att: any) => att.name || "Attachment").join(", ")}
                                aria-label={`${msgAtts.length} ${msgAtts.length === 1 ? "attachment" : "attachments"}`}
                                className="inline-flex items-center gap-1 shrink-0 text-xs font-semibold text-primary"
                              >
                                <Paperclip size={15} />
                                {msgAtts.length}
                              </span>
                            )}
                            <span className="text-xs shrink-0 text-muted-foreground">{format(new Date(time), "MMM d")}</span>
                          </button>
                          {expandedRows[msg.id] && (
                            <div className="px-4 py-3 border-l-4" style={{ borderLeftColor: borderColor }}>
                              {renderMessageBody(msg)}
                              {msgAtts.length > 0 && (
                                <div className="flex items-center gap-2 flex-wrap mt-3 pt-3 border-t">
                                  {msgAtts.map((att: any, i: number) => (
                                    <a
                                      key={i}
                                      {...attachmentLinkProps(att)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-muted/60 hover:bg-muted border text-[11px] font-sans text-foreground max-w-[140px] truncate transition-colors"
                                      title={att.name || "Attachment"}
                                    >
                                      <span className="truncate">{att.name || "Attachment"}</span>
                                    </a>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {unreadCount > 0 && (
              <div
                className="uppercase text-[11px] font-semibold rounded-md px-3 py-1.5"
                style={{ backgroundColor: "#FFF7ED", border: "1px solid #FED7AA", color: "#92400E" }}
              >
                NEW SINCE YOU LAST LOOKED — {unreadCount} message{unreadCount === 1 ? "" : "s"}
              </div>
            )}

            {full.map((msg: any) => renderMessageSection(msg, true))}

            {threadMessages.length === 0 && (
              <div className="text-center py-8 text-muted-foreground text-sm">No messages in this thread</div>
            )}
          </div>

          {/* MARK AS QUOTED (SCROLLS — only before quoting) */}
          {!quotedAt && (
            <div className="mt-6 pt-4 border-t flex items-center gap-2 flex-wrap">
              <Button
                size="sm"
                variant="outline"
                className="rounded-xl gap-1 text-xs min-h-[36px]"
                onClick={handleMarkAsQuoted}
                disabled={markingQuoted}
              >
                <BookCheck size={12} /> Mark as Quoted
              </Button>
            </div>
          )}
        </div>

        {/* BOTTOM ACTION BAR: pinned only once Quoted */}
        {quotedAt && (
          <div className="border-t p-4 flex items-center gap-2 flex-wrap bg-background shrink-0">
            <Button
              size="sm"
              variant="outline"
              className="rounded-xl gap-1 text-xs min-h-[36px] bg-teal-50 border-teal-300 text-teal-700 dark:bg-teal-900/30 dark:border-teal-700 dark:text-teal-300 cursor-default"
              disabled
            >
              <BookCheck size={12} /> Quoted ✓ {format(new Date(quotedAt), "MMM d")}
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
