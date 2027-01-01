import { useParams, useNavigate } from "react-router-dom";
import {
  useOrder,
  useOrders,
  useUpdateOrder,
  useOrderDocuments,
  useUploadDocument,
  useArchiveOrder,
  useRenameDocument,
  useDeleteDocument,
  getNextBolNumber,
  updateCatalogLastRun,
  getSignedUrl,
  extractStoragePath,
  useOrderItems,
  useUpdateOrderItem,
  useDeleteOrderItem,
  OrderItem,
} from "@/lib/data";
import { sendStageEmail, getCompletedStageEmail, getShipStageEmail } from "@/lib/emailData";
import {
  STAGES,
  checklistCount,
  daysUntilDue,
  daysSinceCreated,
  DOC_TYPES,
  formatAddress,
  formatDateShort,
  getStageBadgeClass,
  getStageLabel,
} from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  ArrowLeft,
  Check,
  Eye,
  Upload,
  FileText,
  Pencil,
  Trash2,
  Download,
  ArrowDown,
  Link2,
  Plus,
  X,
} from "lucide-react";
import { pushToMoneySlate, getMoneySlateStatus } from "@/lib/quickbooks";
import { invoiceLines, vendorPoLines } from "@/lib/moneySlateLines";
import { docStatus, createRequestId, ordersOnSameInvoice, ordersOnSamePo, stageEmailContact, todayPacific } from "@/lib/orderAccounting";
import { MoneySlateRow } from "@/components/orders/MoneySlateRow";
import { toast } from "sonner";
import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import { format, addWeeks } from "date-fns";
import { jsPDF } from "jspdf";
import { supabase } from "@/integrations/supabase/client";
import { generateBolPdf } from "@/lib/generateBolPdf";
import { useQuery, useQueryClient } from "@tanstack/react-query";

// Inline editable field component
/** Asks Money Slate whether a PO or invoice went out, when the page opens and when Abu comes back to it. */
function useDocStatus(kind: "invoice" | "po", number: string | null | undefined) {
  return useQuery({
    queryKey: ["money_slate_status", kind, number],
    queryFn: () => getMoneySlateStatus(kind, number!),
    enabled: !!number,
    staleTime: 0,
    refetchOnWindowFocus: "always",
    retry: false,
  });
}

function EditableField({
  label,
  value,
  onSave,
  type = "text",
}: {
  label: string;
  value: string | number | null | undefined;
  onSave: (val: string) => void;
  type?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState("");

  const startEdit = () => {
    setEditValue(value?.toString() || "");
    setEditing(true);
  };

  const save = () => {
    setEditing(false);
    if (editValue !== (value?.toString() || "")) {
      onSave(editValue);
    }
  };

  return (
    <div className="flex justify-between items-center group">
      <span className="text-muted-foreground">{label}</span>
      {editing ? (
        type === "textarea" ? (
          <Textarea
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onBlur={save}
            className="w-48 text-sm"
            autoFocus
            rows={3}
          />
        ) : (
          <Input
            type={type}
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => e.key === "Enter" && save()}
            className="h-7 text-sm w-48"
            autoFocus
          />
        )
      ) : (
        <span className="flex items-center gap-1 cursor-pointer text-right" onClick={startEdit}>
          <span>
            {value?.toString() ? (type === "number" ? Number(value).toLocaleString() : value.toString()) : "—"}
          </span>
          <Pencil
            size={12}
            className="text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
          />
        </span>
      )}
    </div>
  );
}

export default function OrderDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: order, isLoading } = useOrder(id!);
  const { data: allOrders = [] } = useOrders();
  const { data: documents = [] } = useOrderDocuments(id!);
  const { data: orderItems = [] } = useOrderItems(id!);
  const updateOrder = useUpdateOrder();
  const updateOrderItem = useUpdateOrderItem();
  const deleteOrderItem = useDeleteOrderItem();
  const uploadDoc = useUploadDocument();
  const archiveOrder = useArchiveOrder();
  const renameDoc = useRenameDocument();
  const deleteDoc = useDeleteDocument();
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploadType, setUploadType] = useState("Other");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; file_url: string } | null>(null);
  const [moveBackOpen, setMoveBackOpen] = useState(false);
  const [moveBackTarget, setMoveBackTarget] = useState("");
  const [shipConfirmOpen, setShipConfirmOpen] = useState(false);
  const [sendConfirm, setSendConfirm] = useState<"wip" | "completed" | null>(null);
  const [shipDateEditing, setShipDateEditing] = useState(false);
  const [bolDialogOpen, setBolDialogOpen] = useState(false);
  const [bolCarrier, setBolCarrier] = useState("WILL CALL");
  const [bolRegenOpen, setBolRegenOpen] = useState(false);
  const [deleteOrderOpen, setDeleteOrderOpen] = useState(false);

  const [bolChoiceOpen, setBolChoiceOpen] = useState(false);
  const [creating, setCreating] = useState<"invoice" | "po" | null>(null);
  const creatingRef = useRef(false);

  const [editingVendorPo, setEditingVendorPo] = useState(false);
  const [vendorPoValue, setVendorPoValue] = useState("");
  const [vendorPoApplyOpen, setVendorPoApplyOpen] = useState(false);
  const [pendingVendorPo, setPendingVendorPo] = useState("");

  // Notes editing
  const [editingNotes, setEditingNotes] = useState(false);
  const [notesValue, setNotesValue] = useState("");

  const update = useCallback(
    async (updates: Record<string, any>) => {
      if (!id) return;
      await updateOrder.mutateAsync({ id, ...updates } as any);
    },
    [id, updateOrder],
  );

  const relatedOrders = useMemo(() => (order ? ordersOnSamePo(order, allOrders) : []), [order, allOrders]);

  const hasRelatedOrders = relatedOrders.length > 0;

  const poQuery = useDocStatus("po", order?.vendor_po);
  const invoiceQuery = useDocStatus("invoice", order?.invoice_num);
  const poLive = poQuery.isError ? null : poQuery.data;
  const invoiceLive = invoiceQuery.isError ? null : invoiceQuery.data;

  const [checkingPaid, setCheckingPaid] = useState(false);
  const checkPaidStatus = async () => {
    setCheckingPaid(true);
    try {
      const { data: live, error } = await invoiceQuery.refetch();
      if (error) toast.error(`Could not check status: ${error.message || "network error"}`);
      else if (!live?.found) toast.error("Could not check status: Invoice not found");
      // When it is paid, the code below saves it on the order and says so.
      else if (!live.paid) toast(`Still unpaid in Money Slate (status: ${live.status}).`);
    } finally {
      setCheckingPaid(false);
    }
  };

  // Copy "sent" and "paid" onto the order. "Sent" only ever turns on. "Paid" always matches Money Slate,
  // on or off, because Money Slate is the only place an invoice is marked paid.
  const syncingRef = useRef(false);
  useEffect(() => {
    if (!order || syncingRef.current) return;
    const changes: { id: string; [field: string]: unknown }[] = [];
    if (poLive?.sent && !order.vendor_po_reviewed) changes.push({ id: order.id, vendor_po_reviewed: true });
    let paidChange: boolean | null = null;
    if (order.invoice_num && invoiceLive) {
      // One invoice can cover several orders.
      for (const o of ordersOnSameInvoice(order, relatedOrders)) {
        const change: { id: string; [field: string]: unknown } = { id: o.id };
        if (invoiceLive.sent && !o.invoice_reviewed) change.invoice_reviewed = true;
        // Turning it off waits for a fresh answer, and never happens when Money Slate does not have the invoice.
        const turnOff = invoiceLive.found && !invoiceLive.paid && !invoiceQuery.isFetching;
        if (invoiceLive.paid ? !o.paid : o.paid && turnOff) {
          change.paid = invoiceLive.paid;
          if (o.id === order.id) paidChange = invoiceLive.paid;
        }
        if (Object.keys(change).length > 1) changes.push(change);
      }
    }
    if (changes.length === 0) return;
    syncingRef.current = true;
    (async () => {
      try {
        for (const change of changes) await updateOrder.mutateAsync(change as any);
        if (paidChange === true) {
          toast.success(`Invoice ${order.invoice_num} is paid in Money Slate, so this order is marked paid.`);
        } else if (paidChange === false) {
          toast.warning(`Invoice ${order.invoice_num} is not paid in Money Slate, so this order is marked unpaid.`, {
            duration: 10000,
          });
        }
      } catch (e) {
        console.error("Could not save the Money Slate status:", e);
      } finally {
        syncingRef.current = false;
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, relatedOrders, poLive, invoiceLive, invoiceQuery.isFetching]);

  if (isLoading || !order) return <div className="p-8 text-muted-foreground">Loading...</div>;

  const stageIndex = STAGES.findIndex((s) => s.key === order.stage);
  const checked = checklistCount(order);
  const allChecked = checked === 6;
  const days = daysUntilDue(order.due_date);
  const daysInPreflight = daysSinceCreated(order.date_entered);

  const saveField = (field: string, type?: string) => (val: string) => {
    let parsed: any = val || null;
    if (type === "number") parsed = val ? parseInt(val) : null;
    update({ [field]: parsed });
    toast.success("Updated successfully");
  };

  const moveStage = async (newStage: string, override: boolean = false) => {
    const movingForward = STAGES.findIndex((s) => s.key === newStage) > stageIndex;
    // Soft gates: the vendor PO goes out before WIP, the invoice before Completed.
    if (movingForward && !override && (newStage === "wip" || newStage === "completed")) {
      const [done, number, query] =
        newStage === "wip"
          ? ([order.vendor_po_reviewed, order.vendor_po, poQuery] as const)
          : ([order.invoice_reviewed, order.invoice_num, invoiceQuery] as const);
      // Ask again first, in case it was sent a moment ago.
      if (!done && !(number && (await query.refetch()).data?.sent)) {
        setSendConfirm(newStage);
        return;
      }
    }
    // Soft gate: payment not confirmed → open confirmation dialog
    // (Net 30 / rush orders for trusted clients can override)
    if (newStage === "to_ship" && !order.paid && !override) {
      setShipConfirmOpen(true);
      return;
    }
    const updates: Record<string, any> = { stage: newStage };
    if (newStage === "wip") {
      updates.due_date = format(addWeeks(new Date(), 4), "yyyy-MM-dd");
    }
    await update(updates);
    // Moving an order back must not email the client again.
    if (newStage === "completed" && movingForward) {
      const names = new Set(orderItems.length ? orderItems.map((i) => i.item_name) : [order.item_name]);
      for (const name of names) await updateCatalogLastRun(order.client_id, name);
      queryClient.invalidateQueries({ queryKey: ["catalog"] });
    }
    if ((newStage === "completed" || newStage === "to_ship") && movingForward) {
      const contact = stageEmailContact(order.clients, newStage);
      const what = newStage === "completed" ? "Completion email" : "Ship notification";
      if (!contact) {
        toast.warning(
          `No email on file for ${order.clients?.company || "this client"}, so no ${what.toLowerCase()} was sent.`,
          { duration: 10000 },
        );
      } else {
        const { subject, body } =
          newStage === "completed"
            ? getCompletedStageEmail(contact.name)
            : getShipStageEmail(contact.name, !!order.paid);
        try {
          await sendStageEmail({
            to_email: contact.email,
            to_name: contact.name,
            subject,
            body_html: body,
            order_id: order.id,
            category: "ORDER_UPDATE",
          });
          toast.success(`${what} sent to ${contact.email}`);
        } catch {
          toast.error(`Failed to send ${what.toLowerCase()}`);
        }
      }
    }
    toast.success(`Order moved to ${STAGES.find((s) => s.key === newStage)?.label}`);
  };

  const invoiceGroup = ordersOnSameInvoice(order, relatedOrders);

  const toPushItems = (items: OrderItem[]) =>
    items.map((item) => ({
      item_name: item.item_name,
      bottle_size: item.bottle_size,
      bottle_color: item.bottle_color,
      material: item.material,
      bottle_type: item.bottle_type,
      num_colors: item.num_colors,
      quantity: item.quantity,
    }));

  // One click = one document, even on a double-click.
  const runOnce = async (kind: "invoice" | "po", work: () => Promise<void>) => {
    if (creatingRef.current) return;
    creatingRef.current = true;
    setCreating(kind);
    try {
      await work();
    } catch (e) {
      console.error("Create in Money Slate failed:", e);
      toast.error("Something went wrong. Check Money Slate before trying again.");
    } finally {
      creatingRef.current = false;
      setCreating(null);
    }
  };

  // Money Slate makes the number. It is only saved here once Money Slate confirms it.
  const notConfirmed = (what: string) =>
    toast.error(`${what} was not confirmed. Click the button again. It is safe and will not make a second one.`, {
      duration: 15000,
    });

  const notSavedHere = (what: string, num: string) =>
    toast.error(
      `${what} ${num} is in Money Slate, but the number could not be saved here. Click the button again. It will not make a second one.`,
      { duration: 20000 },
    );

  const createVendorPo = () =>
    runOnce("po", async () => {
      const priced = vendorPoLines(orderItems);
      if (priced.problem) {
        toast.error(priced.problem);
        return;
      }
      const made = await pushToMoneySlate({
        action: "create_vendor_po",
        vendor_external_id: "arco",
        client_company_name: order.clients?.company || "",
        request_id: createRequestId("po", [order.id], order.vendor_po),
        expected_delivery_date: null,
        items: toPushItems(orderItems),
        lines: priced.lines,
      });
      if (!made?.number) {
        notConfirmed("Vendor PO");
        return;
      }
      try {
        await update({ vendor_po: made.number, vendor_po_reviewed: false });
      } catch (e) {
        console.error("Could not save the PO number:", e);
        notSavedHere("Vendor PO", made.number);
        return;
      }
      if (priced.needsPrice) {
        toast.warning("No print price on file for this job, so Print is $0. Fill it in on the draft.");
      }
    });

  const createInvoice = () =>
    runOnce("invoice", async () => {
      let items = orderItems;
      if (invoiceGroup.length > 1) {
        const { data, error } = await supabase
          .from("order_items")
          .select("*")
          .in("order_id", invoiceGroup.map((o) => o.id))
          .order("created_at");
        if (error) {
          toast.error("Could not load the items on the other orders. Try again.");
          return;
        }
        items = data as unknown as OrderItem[];
        const empty = invoiceGroup.find((o) => !items.some((i) => i.order_id === o.id));
        if (empty) {
          toast.error(`The order "${empty.item_name}" has no items. Add one, then try again.`);
          return;
        }
      }
      const priced = invoiceLines(items);
      if (priced.problem) {
        toast.error(priced.problem);
        return;
      }
      const made = await pushToMoneySlate({
        action: "create_invoice",
        client_external_id: order.clients?.id || "",
        client_po_number: order.client_po || "",
        request_id: createRequestId("invoice", invoiceGroup.map((o) => o.id), order.invoice_num),
        due_date: null,
        payment_terms: null,
        items: toPushItems(items),
        lines: priced.lines,
      });
      if (!made?.number) {
        notConfirmed("Invoice");
        return;
      }
      const num = made.number;
      // Keep going if one order fails, so as many as possible get the number.
      const missed: string[] = [];
      for (const o of invoiceGroup) {
        try {
          await updateOrder.mutateAsync({ id: o.id, invoiced: true, invoice_num: num, invoice_reviewed: false } as any);
        } catch (e) {
          console.error("Could not save the invoice number:", e);
          missed.push(o.item_name);
        }
      }
      if (missed.length === invoiceGroup.length) {
        notSavedHere("Invoice", num);
        return;
      }
      if (missed.length > 0) {
        // The group is split now, so clicking Create on a missed order WOULD make a second invoice.
        toast.error(
          `Invoice ${num} was made, but the number was not saved on: ${missed.join(", ")}. Open each one and type ${num} in "Invoice #". Do not click Create Invoice there.`,
          { duration: Infinity, closeButton: true },
        );
      }
      if (priced.needsPrice) {
        toast.warning("No print price on file for this job, so Print is $0. Fill it in on the draft.");
      }
    });

  const confirmSentAnotherWay = async () => {
    const stage = sendConfirm;
    setSendConfirm(null);
    if (stage === "wip") {
      await update({ vendor_po_reviewed: true });
      await moveStage("wip", true);
    } else if (stage === "completed") {
      // One invoice can cover several orders, so this counts for all of them.
      for (const o of order.invoice_num ? invoiceGroup : [order]) {
        await updateOrder.mutateAsync({ id: o.id, invoice_reviewed: true } as any);
      }
      await moveStage("completed", true);
    }
  };

  const handleArchive = async () => {
    if (!confirm("Archive this order? It will be moved to Completed Orders.")) return;
    await archiveOrder.mutateAsync(order);
    toast.success("Order archived");
    navigate("/orders");
  };

  const handleDeleteOrder = async () => {
    if (!id) return;
    for (const doc of documents) {
      const storagePath = extractStoragePath(doc.file_url);
      await supabase.storage.from("order-documents").remove([storagePath]);
    }
    await supabase.from("order_documents").delete().eq("order_id", id);
    const { error } = await supabase.from("orders").delete().eq("id", id);
    if (error) {
      toast.error("Failed to delete order");
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["orders"] });
    toast.success("Order deleted");
    navigate("/orders");
  };

  const convertImageToPdf = async (file: File): Promise<File> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const pdf = new jsPDF({
          orientation: img.width > img.height ? "landscape" : "portrait",
          unit: "px",
          format: [img.width, img.height],
        });
        pdf.addImage(img, "JPEG", 0, 0, img.width, img.height);
        const blob = pdf.output("blob");
        const pdfName = file.name.replace(/\.(jpg|jpeg|png)$/i, ".pdf");
        resolve(new File([blob], pdfName, { type: "application/pdf" }));
      };
      img.src = URL.createObjectURL(file);
    });
  };

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || !id) return;
    for (let file of Array.from(files)) {
      if (/\.(jpg|jpeg|png)$/i.test(file.name)) {
        file = await convertImageToPdf(file);
      }
      await uploadDoc.mutateAsync({ orderId: id, file, fileType: uploadType });
    }
    toast.success("Document uploaded");
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    handleFileUpload(e.dataTransfer.files);
  };

  const startRename = (doc: { id: string; file_name: string }) => {
    setRenamingId(doc.id);
    setRenameValue(doc.file_name);
  };

  const saveRename = async () => {
    if (renamingId && renameValue.trim() && id) {
      await renameDoc.mutateAsync({ id: renamingId, file_name: renameValue.trim(), orderId: id });
      toast.success("Document renamed");
    }
    setRenamingId(null);
  };

  const confirmDelete = async () => {
    if (deleteTarget && id) {
      await deleteDoc.mutateAsync({ id: deleteTarget.id, orderId: id, file_url: deleteTarget.file_url });
      toast.success("Document deleted");
    }
    setDeleteTarget(null);
  };

  const openPreview = async (fileUrl: string) => {
    try {
      const url = await getSignedUrl(fileUrl);
      setPreviewUrl(url);
    } catch {
      toast.error("Failed to load document");
    }
  };

  const downloadFile = async (fileUrl: string, name: string) => {
    try {
      const url = await getSignedUrl(fileUrl);
      const response = await fetch(url);
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch {
      toast.error("Failed to download document");
    }
  };

  const initiateGenerateBol = () => {
    if (hasRelatedOrders) {
      setBolChoiceOpen(true);
    } else {
      setBolDialogOpen(true);
    }
  };

  const handleGenerateBol = async (combined = false) => {
    if (!order || !id) return;
    const bolNum = await getNextBolNumber();
    const combOrders = combined ? relatedOrders : undefined;

    const pdfBlob = generateBolPdf({ bolNumber: bolNum, carrier: bolCarrier, order, combinedOrders: combOrders });
    const pdfFile = new File([pdfBlob], `BOL-${bolNum}.pdf`, { type: "application/pdf" });
    const filePath = `${id}/${Date.now()}_BOL-${bolNum}.pdf`;
    await supabase.storage.from("order-documents").upload(filePath, pdfFile);

    await supabase.from("order_documents").insert({
      order_id: id,
      file_name: `BOL-${bolNum}.pdf`,
      file_type: "Signed BOL",
      file_url: filePath,
    });
    await update({ outgoing_bol: bolNum });

    if (combined) {
      for (const ro of relatedOrders) {
        await supabase.from("order_documents").insert({
          order_id: ro.id,
          file_name: `BOL-${bolNum}.pdf`,
          file_type: "Signed BOL",
          file_url: filePath,
        });
        await updateOrder.mutateAsync({ id: ro.id, outgoing_bol: bolNum } as any);
      }
    }

    queryClient.invalidateQueries({ queryKey: ["order_documents", id] });
    queryClient.invalidateQueries({ queryKey: ["orders"] });
    setBolDialogOpen(false);
    setBolChoiceOpen(false);
    toast.success(`BOL #${bolNum} generated${combined ? ` for ${relatedOrders.length + 1} items` : ""}`);
  };

  const handleRegenerateBol = async () => {
    if (!order || !id || !order.outgoing_bol) return;
    const bolNum = order.outgoing_bol;

    const existingBols = documents.filter((d) => d.file_name.startsWith("BOL-"));
    for (const doc of existingBols) {
      const storagePath = extractStoragePath(doc.file_url);
      await supabase.storage.from("order-documents").remove([storagePath]);
      await supabase.from("order_documents").delete().eq("id", doc.id);
    }

    const pdfBlob = generateBolPdf({ bolNumber: bolNum, carrier: bolCarrier, order });
    const pdfFile = new File([pdfBlob], `BOL-${bolNum}.pdf`, { type: "application/pdf" });
    const filePath = `${id}/${Date.now()}_BOL-${bolNum}.pdf`;
    await supabase.storage.from("order-documents").upload(filePath, pdfFile);
    await supabase.from("order_documents").insert({
      order_id: id,
      file_name: `BOL-${bolNum}.pdf`,
      file_type: "Signed BOL",
      file_url: filePath,
    });
    queryClient.invalidateQueries({ queryKey: ["order_documents", id] });
    setBolRegenOpen(false);
    toast.success("BOL regenerated successfully");
  };

  const startVendorPoEdit = () => {
    setVendorPoValue(order.vendor_po || "");
    setEditingVendorPo(true);
  };

  const saveVendorPo = async () => {
    setEditingVendorPo(false);
    const val = vendorPoValue.trim() || null;
    if (val === order.vendor_po) return;

    if (hasRelatedOrders && val) {
      setPendingVendorPo(val);
      setVendorPoApplyOpen(true);
    } else {
      await update({ vendor_po: val, vendor_po_reviewed: false });
      toast.success("Vendor PO updated");
    }
  };

  const applyVendorPoToGroup = async (applyAll: boolean) => {
    await update({ vendor_po: pendingVendorPo, vendor_po_reviewed: false });
    if (applyAll) {
      for (const ro of relatedOrders) {
        await updateOrder.mutateAsync({ id: ro.id, vendor_po: pendingVendorPo, vendor_po_reviewed: false } as any);
      }
      toast.success(`Vendor PO applied to ${relatedOrders.length + 1} orders`);
    } else {
      toast.success("Vendor PO updated");
    }
    setVendorPoApplyOpen(false);
  };

  const startNotesEdit = () => {
    setNotesValue(order.notes || "");
    setEditingNotes(true);
  };

  const saveNotes = () => {
    setEditingNotes(false);
    const val = notesValue.trim() || null;
    if (val !== (order.notes || null)) {
      update({ notes: val });
      toast.success("Updated successfully");
    }
  };

  const previousStages = STAGES.slice(0, stageIndex);

  const checklistItems = [
    { key: "checklist_new_client_form", label: "New Client Form" },
    { key: "checklist_artwork_in", label: "Artwork In" },
    { key: "checklist_proof_approved", label: "Proof Approved" },
    { key: "checklist_purchase_order", label: "Purchase Order" },
    { key: "checklist_bottles", label: "Bottles" },
    { key: "checklist_art_order_logged", label: "New Art / Order Logged" },
  ];

  const showDueDate = order.stage === "wip";
  const showDaysInPreflight = order.stage === "preflight";

  return (
    <div className="p-4 md:p-6 space-y-6 max-w-[1200px]">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
          <ArrowLeft size={16} />
        </Button>
        <div>
          <h1 className="text-2xl font-bold">{order.item_name}</h1>
          <p className="text-muted-foreground">{order.clients?.company}</p>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="bg-card rounded-lg border p-6">
        <div className="flex items-center justify-between">
          {STAGES.map((stage, i) => (
            <div key={stage.key} className="flex items-center flex-1">
              <div className="flex flex-col items-center">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                    i < stageIndex
                      ? "bg-success text-success-foreground"
                      : i === stageIndex
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground"
                  }`}
                >
                  {i < stageIndex ? <Check size={14} /> : i + 1}
                </div>
                <span className={`text-xs mt-1 ${i === stageIndex ? "font-semibold" : "text-muted-foreground"}`}>
                  {stage.label}
                </span>
              </div>
              {i < STAGES.length - 1 && (
                <div className={`flex-1 h-0.5 mx-2 ${i < stageIndex ? "bg-success" : "bg-muted"}`} />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Action Bar */}
      <div className="bg-primary/10 rounded-lg border border-primary/20 p-4 flex flex-wrap items-center gap-3">
        {previousStages.length > 0 && (
          <Button variant="outline" size="sm" onClick={() => setMoveBackOpen(true)}>
            <ArrowDown size={14} className="mr-1 rotate-90" /> Move Back
          </Button>
        )}
        {order.stage === "preflight" && <Button onClick={() => moveStage("wip")}>Move to WIP</Button>}
        {order.stage === "wip" && <Button onClick={() => moveStage("completed")}>Mark Completed</Button>}
        {order.stage === "completed" && <Button onClick={() => moveStage("to_ship")}>Move to Ship</Button>}
        {order.stage === "to_ship" && (
          <>
            {!order.outgoing_bol && <Button onClick={initiateGenerateBol}>Generate BOL</Button>}
            {order.outgoing_bol && (
              <>
                {(() => {
                  const bolDoc = documents.find((d) => d.file_name.startsWith("BOL-"));
                  return bolDoc ? (
                    <Button variant="outline" onClick={() => openPreview(bolDoc.file_url)}>
                      <Eye size={14} className="mr-1" /> View/Download BOL
                    </Button>
                  ) : null;
                })()}
                <Button variant="outline" onClick={() => setBolRegenOpen(true)}>
                  Regenerate BOL
                </Button>
              </>
            )}
            {order.outgoing_bol && !order.bol_signed && (
              <Button
                onClick={async () => {
                  await update({ bol_signed: true });
                  toast.success("BOL marked as signed");
                }}
              >
                Mark BOL Signed
              </Button>
            )}
            {order.bol_signed && (
              <Button
                onClick={() => {
                  update({ shipped: true, ship_date: todayPacific() });
                  moveStage("close");
                }}
              >
                Move to Close
              </Button>
            )}
          </>
        )}
        {order.stage === "close" && <Button onClick={handleArchive}>Archive & Close Order</Button>}
      </div>

      {/* Two Column Layout */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Checklist */}
        <div className="bg-card rounded-lg border p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold">Pre-Flight Checklist</h3>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  update({
                    checklist_new_client_form: true,
                    checklist_artwork_in: true,
                    checklist_proof_approved: true,
                    checklist_purchase_order: true,
                    checklist_bottles: true,
                    checklist_art_order_logged: true,
                  })
                }
              >
                Check All
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  update({
                    checklist_new_client_form: false,
                    checklist_artwork_in: false,
                    checklist_proof_approved: false,
                    checklist_purchase_order: false,
                    checklist_bottles: false,
                    checklist_art_order_logged: false,
                  })
                }
              >
                Uncheck All
              </Button>
            </div>
          </div>
          <div className="space-y-3">
            {checklistItems.map((item) => (
              <label key={item.key} className="flex items-center gap-3 cursor-pointer">
                <Checkbox checked={(order as any)[item.key]} onCheckedChange={(val) => update({ [item.key]: val })} />
                <span className="text-sm">{item.label}</span>
              </label>
            ))}
          </div>
          <div
            className={`mt-4 p-2 rounded text-sm text-center font-medium ${allChecked ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-700"}`}
          >
            {allChecked ? "✓ All clear" : `⏳ ${6 - checked} item(s) needed`}
          </div>
        </div>

        {/* Order Details */}
        <div className="bg-card rounded-lg border p-5">
          <h3 className="font-semibold mb-4">Order Details</h3>
          <div className="space-y-2 text-sm">
            <Detail label="Date Entered" value={formatDateShort(order.date_entered)} />
            {showDaysInPreflight && (
              <Detail
                label="Days in New Order"
                value={`${daysInPreflight} day${daysInPreflight !== 1 ? "s" : ""}`}
                className={
                  daysInPreflight > 14
                    ? "text-destructive font-medium"
                    : daysInPreflight > 7
                      ? "text-amber-600 font-medium"
                      : ""
                }
              />
            )}
            {showDueDate && (
              <>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Due Date</span>
                  <Input
                    type="date"
                    value={order.due_date || ""}
                    onChange={(e) => update({ due_date: e.target.value })}
                    className="w-40 h-8 text-sm"
                  />
                </div>
                {days !== null && (
                  <Detail
                    label="Status"
                    value={days < 0 ? `${Math.abs(days)} days overdue` : `${days} days remaining`}
                    className={days < 0 ? "text-destructive font-medium" : days < 7 ? "text-warning font-medium" : ""}
                  />
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Order Items */}
      <div className="bg-card rounded-lg border p-5">
        <h3 className="font-semibold mb-4">Items ({orderItems.length})</h3>
        <div className="overflow-hidden rounded-lg border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="text-left p-3 font-medium">Item Name</th>
                <th className="text-left p-3 font-medium">Type</th>
                <th className="text-left p-3 font-medium">Size</th>
                <th className="text-left p-3 font-medium">Material</th>
                <th className="text-left p-3 font-medium">Color</th>
                <th className="text-left p-3 font-medium">Colors</th>
                <th className="text-left p-3 font-medium">Qty</th>
                <th className="text-left p-3 font-medium">Packing</th>
                <th className="p-3 w-8"></th>
              </tr>
            </thead>
            <tbody>
              {orderItems.map((item) => (
                <OrderItemRow
                  key={item.id}
                  item={item}
                  orderId={id!}
                  onUpdate={updateOrderItem}
                  onDelete={deleteOrderItem}
                />
              ))}
              {orderItems.length === 0 && (
                <tr>
                  <td colSpan={9} className="p-4 text-center text-muted-foreground">
                    No items
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* PO/Invoice + Shipping */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-card rounded-lg border p-5">
          <h3 className="font-semibold mb-4">PO & Invoice</h3>
          <div className="space-y-2 text-sm">
            <EditableField label="Client PO" value={order.client_po} onSave={saveField("client_po")} />
            <div className="flex justify-between items-center">
              <span className="text-muted-foreground">Vendor PO</span>
              <div className="flex items-center gap-1">
                {editingVendorPo ? (
                  <Input
                    value={vendorPoValue}
                    onChange={(e) => setVendorPoValue(e.target.value)}
                    onBlur={saveVendorPo}
                    onKeyDown={(e) => e.key === "Enter" && saveVendorPo()}
                    className="h-7 text-sm w-32"
                    autoFocus
                  />
                ) : (
                  <>
                    <span>{order.vendor_po || "—"}</span>
                    <button onClick={startVendorPoEdit} className="text-muted-foreground hover:text-foreground p-0.5">
                      <Pencil size={12} />
                    </button>
                  </>
                )}
              </div>
            </div>
            <MoneySlateRow
              kind="Vendor PO"
              number={order.vendor_po}
              status={docStatus(order.vendor_po, order.vendor_po_reviewed, poLive)}
              createLabel="Create Vendor PO"
              busy={creating === "po"}
              onCreate={createVendorPo}
            />
            <EditableField
              label="Invoice #"
              value={order.invoice_num}
              onSave={(val) => {
                const num = val.trim() || null;
                update({ invoice_num: num, invoiced: !!num, invoice_reviewed: false });
                toast.success("Updated successfully");
              }}
            />
            <MoneySlateRow
              kind="Invoice"
              number={order.invoice_num}
              status={docStatus(order.invoice_num, order.invoice_reviewed, invoiceLive)}
              createLabel={invoiceGroup.length > 1 ? "Create Combined Invoice" : "Create Invoice"}
              busy={creating === "invoice"}
              onCreate={createInvoice}
            />
            {invoiceGroup.length > 1 && (
              <p className="text-xs text-amber-600">
                {invoiceGroup.length} orders share this client PO, so they go on one invoice.
              </p>
            )}
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Paid</span>
              <div className="flex items-center gap-2">
                {(order as any).paid ? (
                  <span className="text-xs font-semibold text-green-600">PAID</span>
                ) : !order.invoice_num ? (
                  <span className="text-xs text-muted-foreground">UNPAID — no invoice yet</span>
                ) : (
                  <button
                    type="button"
                    onClick={checkPaidStatus}
                    disabled={checkingPaid}
                    className="text-xs font-semibold text-red-600 hover:underline disabled:opacity-50"
                  >
                    {checkingPaid ? "Checking…" : "UNPAID — check"}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
        <div className="bg-card rounded-lg border p-5">
          <h3 className="font-semibold mb-4">Shipping</h3>
          <div className="space-y-2 text-sm">
            <Detail label="Shipped" value={order.shipped ? "Yes" : "No"} />
            <div className="flex justify-between items-center group">
              <span className="text-muted-foreground">Ship Date</span>
              {shipDateEditing ? (
                <Input
                  type="date"
                  value={order.ship_date || ""}
                  onChange={(e) => { update({ ship_date: e.target.value || null }); }}
                  onBlur={() => setShipDateEditing(false)}
                  onKeyDown={(e) => { if (e.key === "Enter") setShipDateEditing(false); }}
                  className="h-7 text-sm w-40"
                  autoFocus
                />
              ) : (
                <span className="flex items-center gap-1 cursor-pointer text-right text-primary" onClick={() => setShipDateEditing(true)}>
                  <span>{order.ship_date ? formatDateShort(order.ship_date) : "—"}</span>
                  <Pencil size={12} className="text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                </span>
              )}
            </div>
            <Detail label="Outgoing BOL" value={order.outgoing_bol || "—"} />
            <Detail label="BOL Signed" value={order.bol_signed ? "Yes" : "No"} />
          </div>
        </div>
      </div>

      {/* Related Orders (Same PO) */}
      {hasRelatedOrders && (
        <div className="bg-card rounded-lg border p-5">
          <h3 className="font-semibold mb-4 flex items-center gap-2">
            <Link2 size={16} />
            Related Orders (Same PO: {order.client_po})
          </h3>
          <div className="space-y-2">
            {relatedOrders.map((ro) => (
              <div
                key={ro.id}
                onClick={() => navigate(`/orders/${ro.id}`)}
                className="flex items-center justify-between p-3 rounded-lg bg-muted/30 hover:bg-muted/50 cursor-pointer transition-colors"
              >
                <div>
                  <span className="font-medium text-sm">{ro.item_name}</span>
                  <span className="text-xs text-muted-foreground ml-2">{ro.bottle_size}</span>
                </div>
                <Badge variant="secondary" className={`text-xs ${getStageBadgeClass(ro.stage)}`}>
                  {getStageLabel(ro.stage)}
                </Badge>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Documents */}
      <div className="bg-card rounded-lg border p-5">
        <h3 className="font-semibold mb-4">Documents</h3>
        {documents.length > 0 && (
          <div className="space-y-2 mb-4">
            {documents.map((doc) => (
              <div key={doc.id} className="flex items-center gap-3 p-2 rounded bg-muted/30">
                <FileText size={16} className="text-muted-foreground shrink-0" />
                {renamingId === doc.id ? (
                  <Input
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onBlur={saveRename}
                    onKeyDown={(e) => e.key === "Enter" && saveRename()}
                    className="h-7 text-sm flex-1"
                    autoFocus
                  />
                ) : (
                  <span className="text-sm flex-1">{doc.file_name}</span>
                )}
                <span className="text-xs bg-muted px-2 py-0.5 rounded shrink-0">{doc.file_type}</span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => openPreview(doc.file_url)}
                    className="text-muted-foreground hover:text-foreground p-1"
                    title="Preview"
                  >
                    <Eye size={15} />
                  </button>
                  <button
                    onClick={() => startRename(doc)}
                    className="text-muted-foreground hover:text-foreground p-1"
                    title="Rename"
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    onClick={() => downloadFile(doc.file_url, doc.file_name)}
                    className="text-muted-foreground hover:text-foreground p-1"
                    title="Download"
                  >
                    <Download size={15} />
                  </button>
                  <button
                    onClick={() => setDeleteTarget({ id: doc.id, file_url: doc.file_url })}
                    className="text-muted-foreground hover:text-destructive p-1"
                    title="Delete"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center gap-3 mb-3">
          <Select value={uploadType} onValueChange={setUploadType}>
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DOC_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className="border-2 border-dashed rounded-lg p-8 text-center cursor-pointer hover:bg-muted/20 transition-colors"
        >
          <Upload size={24} className="mx-auto mb-2 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">Drag & drop files here — PNG, JPG, Word, PDF</p>
          <p className="text-xs text-muted-foreground mt-1">Images (JPG/PNG) will be auto-converted to PDF</p>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => handleFileUpload(e.target.files)}
          />
        </div>
      </div>

      {/* Notes - editable */}
      <div
        className="rounded-lg border-l-4 p-5 group"
        style={{ borderLeftColor: "#C2793D", backgroundColor: "#FBF0E5" }}
      >
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-semibold" style={{ color: "#C2793D" }}>
            Notes
          </h3>
          {!editingNotes && (
            <button
              onClick={startNotesEdit}
              className="text-muted-foreground hover:text-foreground p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
            >
              <Pencil size={14} />
            </button>
          )}
        </div>
        {editingNotes ? (
          <Textarea
            value={notesValue}
            onChange={(e) => setNotesValue(e.target.value)}
            onBlur={saveNotes}
            className="text-sm"
            autoFocus
            rows={4}
          />
        ) : (
          <p className="text-sm whitespace-pre-wrap font-bold cursor-pointer" onClick={startNotesEdit}>
            {order.notes || <span className="font-normal text-muted-foreground italic">Click to add notes...</span>}
          </p>
        )}
      </div>

      {/* Client Info */}
      {order.clients && (
        <details className="bg-card rounded-lg border p-5">
          <summary className="font-semibold cursor-pointer">Client Info</summary>
          <div className="mt-3 space-y-1 text-sm">
            <Detail label="Company" value={order.clients.company} />
            <Detail label="Contact" value={order.clients.contact_name} />
            <Detail label="Email" value={order.clients.email} />
            <Detail label="Phone" value={order.clients.phone} />
            <Detail
              label="Address"
              value={formatAddress(
                order.clients.street_address,
                order.clients.city,
                order.clients.state,
                order.clients.zip,
              )}
            />
          </div>
        </details>
      )}

      {/* Document Preview Dialog */}
      <Dialog open={!!previewUrl} onOpenChange={() => setPreviewUrl(null)}>
        <DialogContent className="max-w-4xl max-h-[90vh]">
          <DialogHeader>
            <DialogTitle>Document Preview</DialogTitle>
          </DialogHeader>
          {previewUrl &&
            (previewUrl.toLowerCase().includes(".pdf") ? (
              <iframe src={previewUrl} className="w-full h-[70vh]" />
            ) : (
              <img src={previewUrl} alt="Document" className="max-w-full max-h-[70vh] mx-auto" />
            ))}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Document</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this document? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Move Back Dialog */}
      <Dialog open={moveBackOpen} onOpenChange={setMoveBackOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move Order Back</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Label>Select previous stage:</Label>
            <Select value={moveBackTarget} onValueChange={setMoveBackTarget}>
              <SelectTrigger>
                <SelectValue placeholder="Choose stage" />
              </SelectTrigger>
              <SelectContent>
                {previousStages.map((s) => (
                  <SelectItem key={s.key} value={s.key}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoveBackOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!moveBackTarget}
              onClick={async () => {
                await moveStage(moveBackTarget);
                setMoveBackOpen(false);
                setMoveBackTarget("");
              }}
            >
              Move Back to {STAGES.find((s) => s.key === moveBackTarget)?.label || "..."}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* BOL Choice Dialog (for grouped orders) */}
      <Dialog open={bolChoiceOpen} onOpenChange={setBolChoiceOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Generate Bill of Lading</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            This order is part of PO {order.client_po} with {relatedOrders.length} other item
            {relatedOrders.length > 1 ? "s" : ""}. What would you like to do?
          </p>
          <div className="space-y-3 mt-2">
            <div>
              <Label>Carrier</Label>
              <Input value={bolCarrier} onChange={(e) => setBolCarrier(e.target.value)} />
            </div>
          </div>
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setBolChoiceOpen(false);
                handleGenerateBol(false);
              }}
            >
              BOL for this item only
            </Button>
            <Button onClick={() => handleGenerateBol(true)}>
              Combined BOL for all {relatedOrders.length + 1} items
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* BOL Generation Dialog (single item) */}
      <Dialog open={bolDialogOpen} onOpenChange={setBolDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Generate Bill of Lading</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              A BOL number will be auto-assigned. The PDF will be saved to this order's documents.
            </p>
            <div>
              <Label>Carrier</Label>
              <Input value={bolCarrier} onChange={(e) => setBolCarrier(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBolDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => handleGenerateBol(false)}>Generate BOL</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* The PO or invoice has not been sent from Money Slate */}
      <AlertDialog open={sendConfirm !== null} onOpenChange={(isOpen) => !isOpen && setSendConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {sendConfirm === "wip"
                ? order.vendor_po
                  ? `Vendor PO ${order.vendor_po} not sent`
                  : "No vendor PO yet"
                : order.invoice_num
                  ? `Invoice ${order.invoice_num} not sent`
                  : "No invoice yet"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {sendConfirm === "wip"
                ? "Money Slate has no record of sending this order's PO to the vendor."
                : "Money Slate has no record of sending this order's invoice. Moving to Completed emails the client that the invoice was sent."}
              <br />
              <br />
              Cancel to send it from Money Slate first. Continue only if you already sent it another way.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmSentAnotherWay}>I sent it another way</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Ship Confirmation Dialog */}
      <AlertDialog open={shipConfirmOpen} onOpenChange={setShipConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Payment not confirmed</AlertDialogTitle>
            <AlertDialogDescription>
              This order has not been marked as Paid. Proceed to Ship anyway?
              <br />
              <br />
              Use this for Net 30 terms or trusted-client rush orders. The order will move to Ship with Paid still
              marked No. When the payment arrives, mark the invoice paid in Money Slate. This order will show it the next
              time you open it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                setShipConfirmOpen(false);
                await moveStage("to_ship", true);
              }}
            >
              Yes, Ship Anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* BOL Regeneration Confirmation */}
      <AlertDialog open={bolRegenOpen} onOpenChange={setBolRegenOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Regenerate BOL</AlertDialogTitle>
            <AlertDialogDescription>
              This will generate a new BOL replacing the previous one. The BOL number will remain the same. Continue?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="px-6 pb-2">
            <Label>Carrier</Label>
            <Input value={bolCarrier} onChange={(e) => setBolCarrier(e.target.value)} />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleRegenerateBol}>Regenerate</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Vendor PO Apply to Group Dialog */}
      <Dialog open={vendorPoApplyOpen} onOpenChange={setVendorPoApplyOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Apply Vendor PO</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Apply this Vendor PO to all {relatedOrders.length + 1} items under PO {order.client_po}?
          </p>
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button variant="outline" onClick={() => applyVendorPoToGroup(false)}>
              This item only
            </Button>
            <Button onClick={() => applyVendorPoToGroup(true)}>Apply to all</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Order Dialog */}
      <AlertDialog open={deleteOrderOpen} onOpenChange={setDeleteOrderOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Order</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to permanently delete this order? This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteOrder}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Order Link */}
      <div className="flex justify-end pt-2 pb-8">
        <Button variant="link" className="text-destructive text-sm" onClick={() => setDeleteOrderOpen(true)}>
          <Trash2 size={14} className="mr-1" /> Delete Order
        </Button>
      </div>
    </div>
  );
}

function Detail({ label, value, className }: { label: string; value?: string | null; className?: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className={`${className} whitespace-pre-line text-right`}>{value || "—"}</span>
    </div>
  );
}

function OrderItemRow({
  item,
  orderId,
  onUpdate,
  onDelete,
}: {
  item: OrderItem;
  orderId: string;
  onUpdate: { mutateAsync: (args: any) => Promise<any> };
  onDelete: { mutateAsync: (args: any) => Promise<any> };
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  const startEdit = (field: string, value: any) => {
    setEditValue(value?.toString() || "");
    setEditing(field);
  };

  const save = async (field: string) => {
    setEditing(null);
    const currentVal = (item as any)[field]?.toString() || "";
    if (editValue !== currentVal) {
      let parsed: any = editValue || null;
      if (field === "quantity" || field === "num_colors") parsed = editValue ? parseInt(editValue) : null;
      await onUpdate.mutateAsync({ id: item.id, [field]: parsed });
    }
  };

  const renderCell = (field: string, value: any, type = "text") => {
    if (editing === field) {
      return (
        <Input
          type={type === "number" ? "number" : "text"}
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onBlur={() => save(field)}
          onKeyDown={(e) => e.key === "Enter" && save(field)}
          className="h-7 text-sm w-full"
          autoFocus
        />
      );
    }
    return (
      <span className="cursor-pointer group/cell flex items-center gap-1" onClick={() => startEdit(field, value)}>
        {value?.toString() || "—"}
        <Pencil size={10} className="text-muted-foreground opacity-0 group-hover/cell:opacity-100 shrink-0" />
      </span>
    );
  };

  return (
    <tr className="border-b last:border-b-0 hover:bg-muted/20">
      <td className="p-3 font-medium">{renderCell("item_name", item.item_name)}</td>
      <td className="p-3">{renderCell("bottle_type", item.bottle_type)}</td>
      <td className="p-3">{renderCell("bottle_size", item.bottle_size)}</td>
      <td className="p-3">{renderCell("material", item.material)}</td>
      <td className="p-3">{renderCell("bottle_color", item.bottle_color)}</td>
      <td className="p-3">{renderCell("num_colors", item.num_colors, "number")}</td>
      <td className="p-3">{renderCell("quantity", item.quantity ? item.quantity.toLocaleString() : null, "number")}</td>
      <td className="p-3">{renderCell("packing", item.packing)}</td>
      <td className="p-3">
        <button
          onClick={() => onDelete.mutateAsync({ id: item.id, orderId })}
          className="text-muted-foreground hover:text-destructive p-1"
        >
          <Trash2 size={14} />
        </button>
      </td>
    </tr>
  );
}
