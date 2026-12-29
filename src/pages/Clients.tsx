import { useState, useRef, useCallback } from "react";
import { useClients, useCreateClient, useUpdateClient, useDeleteClient, useOrders } from "@/lib/data";
import { formatAddress } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Plus, Archive, CheckCircle, XCircle, Trash2, RotateCcw, FileText, Loader2, CheckCircle2, AlertCircle, ChevronDown } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import AddressFields from "@/components/AddressFields";
import { pushClientToMoneySlate } from "@/lib/quickbooks";
import { findSimilarClients } from "@/lib/clientMatch";
import { supabase } from "@/integrations/supabase/client";

export default function Clients() {
  const [activeTab, setActiveTab] = useState<"active" | "archived">("active");
  const { data: allClients = [], isLoading } = useClients(true); // fetch all
  const { data: orders = [] } = useOrders();
  const updateClient = useUpdateClient();
  const deleteClient = useDeleteClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; company: string } | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<{ id: string; company: string } | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const navigate = useNavigate();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkAction, setBulkAction] = useState<"archive" | "delete" | null>(null);
  const [bulkWorking, setBulkWorking] = useState(false);

  const switchTab = (tab: "active" | "archived") => {
    setActiveTab(tab);
    setSelectedIds(new Set());
  };

  const toggleSelected = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const runBulk = async () => {
    if (!bulkAction) return;
    const selectedClients = allClients.filter(c => selectedIds.has(c.id));
    const blocked = selectedClients.filter(c => orders.filter(o => o.client_id === c.id && !o.archived).length > 0);
    const eligible = selectedClients.filter(c => !blocked.includes(c));
    if (eligible.length === 0) { setBulkAction(null); return; }
    setBulkWorking(true);
    let success = 0, fail = 0;
    for (const c of eligible) {
      try {
        if (bulkAction === "archive") {
          await updateClient.mutateAsync({ id: c.id, archived: true });
          void pushClientToMoneySlate({ ...(c as any), archived: true });
        } else {
          await deleteClient.mutateAsync(c.id);
        }
        success++;
      } catch (err) {
        console.error("Bulk action failed for", c.company, err);
        fail++;
      }
    }
    setBulkWorking(false);
    if (fail === 0) {
      toast.success(`${success} client${success !== 1 ? "s" : ""} ${bulkAction === "archive" ? "archived" : "deleted"}`);
    } else {
      toast.error(`${success} succeeded, ${fail} failed — please retry the failed ones`);
    }
    setBulkAction(null);
    setSelectedIds(new Set());
  };

  const activeClients = allClients.filter(c => !c.archived);
  const archivedClients = allClients.filter(c => c.archived);
  const clients = activeTab === "active" ? activeClients : archivedClients;

  const handleArchiveClick = (id: string, company: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const activeOrders = orders.filter(o => o.client_id === id && !o.archived);
    if (activeOrders.length > 0) {
      setArchiveError("This client has active orders and cannot be archived. Archive the orders first.");
      setArchiveTarget({ id, company });
    } else {
      setArchiveError(null);
      setArchiveTarget({ id, company });
    }
  };

  const confirmArchive = async () => {
    if (!archiveTarget || archiveError) { setArchiveTarget(null); setArchiveError(null); return; }
    await updateClient.mutateAsync({ id: archiveTarget.id, archived: true });
    const c = allClients.find(x => x.id === archiveTarget.id);
    if (c) void pushClientToMoneySlate({ ...(c as any), archived: true });
    toast.success("Client archived");
    setArchiveTarget(null);
  };

  const restoreClient = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await updateClient.mutateAsync({ id, archived: false });
    const c = allClients.find(x => x.id === id);
    if (c) void pushClientToMoneySlate({ ...(c as any), archived: false });
    toast.success("Client restored");
  };

  const handleDeleteClick = (id: string, company: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const activeOrders = orders.filter(o => o.client_id === id && !o.archived);
    if (activeOrders.length > 0) {
      setDeleteError("This client has active orders and cannot be deleted. Archive them first.");
      setDeleteTarget({ id, company });
    } else {
      setDeleteError(null);
      setDeleteTarget({ id, company });
    }
  };

  const confirmDeleteClient = async () => {
    if (!deleteTarget || deleteError) { setDeleteTarget(null); setDeleteError(null); return; }
    await deleteClient.mutateAsync(deleteTarget.id);
    toast.success("Client deleted");
    setDeleteTarget(null);
  };

  const exportClients = () => {
    const headers = ["Company", "Primary Contact", "Email", "Phone", "Street Address", "City", "State", "Zip", "Billing Street", "Billing City", "Billing State", "Billing Zip", "Form Signed"];
    const rows = clients.map(c => [
      c.company, (c as any).orders_contact_name, (c as any).orders_email, (c as any).orders_phone, c.street_address, c.city, c.state, c.zip,
      c.billing_street, c.billing_city, c.billing_state, c.billing_zip, c.form_signed ? "Yes" : "No"
    ]);
    const csv = [headers.join(","), ...rows.map(r => r.map(v => `"${v || ""}"`).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "clients.csv";
    a.click();
  };

  if (isLoading) return <div className="p-8 text-muted-foreground">Loading...</div>;

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1400px]">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Clients</h1>
        <div className="flex items-center gap-4">
          <Button variant="outline" onClick={exportClients}>Export to Excel</Button>
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button><Plus size={16} className="mr-2" /> New Client</Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
              <DialogHeader><DialogTitle>Add New Client</DialogTitle></DialogHeader>
              <ClientForm onSuccess={() => { setDialogOpen(false); toast.success("Client created"); }} />
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Active / Archived tabs */}
      <div className="flex flex-wrap gap-1">
        <button
          onClick={() => switchTab("active")}
          className={`px-3 py-2 text-xs font-medium rounded-md transition-colors min-h-[44px] ${
            activeTab === "active"
              ? "bg-primary text-primary-foreground"
              : "bg-muted text-muted-foreground hover:bg-muted/80"
          }`}
        >
          Active ({activeClients.length})
        </button>
        <button
          onClick={() => switchTab("archived")}
          className={`px-3 py-2 text-xs font-medium rounded-md transition-colors min-h-[44px] ${
            activeTab === "archived"
              ? "bg-primary text-primary-foreground"
              : "bg-muted text-muted-foreground hover:bg-muted/80"
          }`}
        >
          Archived ({archivedClients.length})
        </button>
      </div>

      {selectedIds.size > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2">
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox
                checked={clients.length > 0 && clients.every(c => selectedIds.has(c.id))}
                onCheckedChange={(v) => {
                  if (v) setSelectedIds(new Set(clients.map(c => c.id)));
                  else setSelectedIds(new Set());
                }}
              />
              Select all
            </label>
            <span className="text-sm text-muted-foreground">{selectedIds.size} selected</span>
          </div>
          <div className="flex items-center gap-2">
            {activeTab === "active" && (
              <Button variant="outline" size="sm" onClick={() => setBulkAction("archive")}>
                <Archive size={14} className="mr-1" /> Archive Selected
              </Button>
            )}
            <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={() => setBulkAction("delete")}>
              <Trash2 size={14} className="mr-1" /> Delete Selected
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())}>Clear</Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {clients.map(client => {
          const activeOrders = orders.filter(o => o.client_id === client.id && !o.archived).length;
          const addr = formatAddress(client.street_address, client.city, client.state, client.zip);
          return (
            <div
              key={client.id}
              className="bg-card rounded-lg border p-5 cursor-pointer hover:shadow-md transition-shadow"
              onClick={() => navigate(`/clients/${client.id}`)}
            >
              <div className="flex items-start justify-between mb-3">
                <div>
                  <h3 className="font-semibold text-lg">{client.company}</h3>
                  {(client as any).orders_contact_name && <p className="text-sm text-muted-foreground">{(client as any).orders_contact_name}</p>}
                </div>
                <div className="flex items-center gap-1">
                  <span onClick={(e) => e.stopPropagation()} className="p-2 min-w-[44px] min-h-[44px] flex items-center justify-center">
                    <Checkbox
                      checked={selectedIds.has(client.id)}
                      onCheckedChange={() => toggleSelected(client.id)}
                    />
                  </span>
                  {activeTab === "active" && (
                    <button onClick={e => handleArchiveClick(client.id, client.company, e)} className="text-muted-foreground hover:text-foreground p-2 min-w-[44px] min-h-[44px] flex items-center justify-center" title="Archive">
                      <Archive size={16} />
                    </button>
                  )}
                  {activeTab === "archived" && (
                    <button onClick={e => restoreClient(client.id, e)} className="text-muted-foreground hover:text-foreground p-2 min-w-[44px] min-h-[44px] flex items-center justify-center" title="Restore">
                      <RotateCcw size={16} />
                    </button>
                  )}
                  <button onClick={e => handleDeleteClick(client.id, client.company, e)} className="text-muted-foreground hover:text-destructive p-2 min-w-[44px] min-h-[44px] flex items-center justify-center" title="Delete">
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
              {(client as any).orders_email && <p className="text-sm text-muted-foreground">{(client as any).orders_email}</p>}
              {(client as any).orders_phone && <p className="text-sm text-muted-foreground">{(client as any).orders_phone}</p>}
              {addr && <p className="text-sm text-muted-foreground whitespace-pre-line mt-1">{addr}</p>}
              <div className="flex items-center gap-4 mt-3 pt-3 border-t">
                <span className="text-xs text-muted-foreground">{activeOrders} active order{activeOrders !== 1 ? "s" : ""}</span>
                <span className="flex items-center gap-1 text-xs">
                  {client.form_signed ? (
                    <><CheckCircle size={12} className="text-green-600" /> Form signed</>
                  ) : (
                    <><XCircle size={12} className="text-muted-foreground" /> Form not signed</>
                  )}
                </span>
              </div>
            </div>
          );
        })}
        {clients.length === 0 && (
          <div className="col-span-full text-center text-muted-foreground py-12">No clients found</div>
        )}
      </div>

      {/* Archive Client Confirmation */}
      <AlertDialog open={!!archiveTarget} onOpenChange={(open) => { if (!open) { setArchiveTarget(null); setArchiveError(null); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{archiveError ? "Cannot Archive Client" : "Archive Client"}</AlertDialogTitle>
            <AlertDialogDescription>
              {archiveError || `Archive "${archiveTarget?.company}"? They will be moved to the Archived tab.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            {!archiveError && (
              <AlertDialogAction onClick={confirmArchive}>Archive</AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Client Confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) { setDeleteTarget(null); setDeleteError(null); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{deleteError ? "Cannot Delete Client" : "Delete Client"}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteError || `Are you sure you want to permanently delete "${deleteTarget?.company}"? This cannot be undone.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            {!deleteError && (
              <AlertDialogAction onClick={confirmDeleteClient} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete</AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk Action Confirmation */}
      <AlertDialog open={!!bulkAction} onOpenChange={(open) => { if (!open && !bulkWorking) setBulkAction(null); }}>
        <AlertDialogContent>
          {(() => {
            const selectedClients = allClients.filter(c => selectedIds.has(c.id));
            const blocked = bulkAction === "archive"
              ? selectedClients.filter(c => orders.filter(o => o.client_id === c.id && !o.archived).length > 0)
              : selectedClients.filter(c => orders.filter(o => o.client_id === c.id && !o.archived).length > 0);
            const eligible = selectedClients.filter(c => !blocked.includes(c));
            const verb = bulkAction === "archive" ? "archive" : "delete";
            const Verb = bulkAction === "archive" ? "Archive" : "Delete";
            if (eligible.length === 0) {
              return (
                <>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Nothing to {verb}</AlertDialogTitle>
                    <AlertDialogDescription>
                      All selected clients have active orders. Archive their orders first.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                  </AlertDialogFooter>
                </>
              );
            }
            return (
              <>
                <AlertDialogHeader>
                  <AlertDialogTitle>{Verb} {eligible.length} client{eligible.length !== 1 ? "s" : ""}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {bulkAction === "archive"
                      ? "These clients will be moved to the Archived tab."
                      : "This permanently deletes these clients and cannot be undone."}
                    {blocked.length > 0 && (
                      <span className="block mt-2">
                        {blocked.length} will be skipped (active orders): {blocked.map(b => b.company).join(", ")}
                      </span>
                    )}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={bulkWorking}>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={(e) => { e.preventDefault(); void runBulk(); }}
                    disabled={bulkWorking}
                    className={bulkAction === "delete" ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : ""}
                  >
                    {bulkWorking ? "Working..." : Verb}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </>
            );
          })()}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function ClientForm({ onSuccess, initialData }: { onSuccess: () => void; initialData?: any }) {
  const createClient = useCreateClient();
  const updateClient = useUpdateClient();
  const isEdit = !!initialData;
  const { data: existingClients = [] } = useClients(true);
  const [form, setForm] = useState({
    company: initialData?.company || "",
    contact_name: initialData?.contact_name || "",
    email: initialData?.email || "",
    phone: initialData?.phone || "",
    street_address: initialData?.street_address || "",
    city: initialData?.city || "",
    state: initialData?.state || "",
    zip: initialData?.zip || "",
    billing_street: initialData?.billing_street || "",
    billing_city: initialData?.billing_city || "",
    billing_state: initialData?.billing_state || "",
    billing_zip: initialData?.billing_zip || "",
    orders_contact_name: initialData?.orders_contact_name || "",
    orders_email: initialData?.orders_email || "",
    orders_phone: initialData?.orders_phone || "",
    ap_contact_name: initialData?.ap_contact_name || "",
    ap_email: initialData?.ap_email || "",
    ap_phone: initialData?.ap_phone || "",
    form_signed: initialData?.form_signed || false,
  });

  // Existing clients (active and archived) that look like the one being added
  const similarClients = isEdit ? [] : findSimilarClients(form, existingClients as any[]);

  // Document upload state
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docStatus, setDocStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [docError, setDocError] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const ACCEPTED_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/jpg"];

  const processFile = useCallback(async (file: File) => {
    // Check for .docx
    if (file.name.toLowerCase().endsWith(".docx") || file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
      setDocFile(file);
      setDocStatus("error");
      setDocError("Please use a PDF or image of the form for best results");
      return;
    }

    const mediaType = file.type || "application/pdf";
    if (!ACCEPTED_TYPES.includes(mediaType)) {
      setDocStatus("error");
      setDocError("Unsupported file type. Use PDF, JPG, or PNG.");
      return;
    }

    setDocFile(file);
    setDocStatus("loading");
    setDocError("");

    try {
      // Convert to base64
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result as string;
          resolve(result.split(",")[1]); // strip data:...;base64,
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const { data, error } = await supabase.functions.invoke("extract-client-form", {
        body: { base64Data: base64, mediaType },
      });

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      const extracted = data.extracted;
      if (!extracted || typeof extracted !== "object") throw new Error("Invalid response");

      // Auto-fill form fields (only non-empty extracted values)
      setForm(prev => ({
        ...prev,
        company: extracted.company || prev.company,
        street_address: extracted.street_address || prev.street_address,
        city: extracted.city || prev.city,
        state: extracted.state || prev.state,
        zip: extracted.zip || prev.zip,
        billing_street: extracted.billing_street || prev.billing_street,
        billing_city: extracted.billing_city || prev.billing_city,
        billing_state: extracted.billing_state || prev.billing_state,
        billing_zip: extracted.billing_zip || prev.billing_zip,
        orders_contact_name: extracted.orders_contact_name || prev.orders_contact_name,
        orders_email: extracted.orders_email || prev.orders_email,
        orders_phone: extracted.orders_phone || prev.orders_phone,
        ap_contact_name: extracted.ap_contact_name || prev.ap_contact_name,
        ap_email: extracted.ap_email || prev.ap_email,
        ap_phone: extracted.ap_phone || prev.ap_phone,
        form_signed: true,
      }));

      setDocStatus("success");
    } catch (err: any) {
      console.error("Document extraction failed:", err);
      setDocStatus("error");
      setDocError("Couldn't read document — please fill in manually");
    }
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) processFile(file);
  }, [processFile]);

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
  }, [processFile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.company) return;

    let clientId: string | undefined;

    if (isEdit) {
      await updateClient.mutateAsync({ id: initialData.id, ...form });
      clientId = initialData.id;
    } else {
      const created = await createClient.mutateAsync(form);
      clientId = created?.id;
    }

    if (clientId) {
      void pushClientToMoneySlate({
        ...form,
        id: clientId,
        archived: isEdit ? initialData.archived === true : false,
      });
    }

    // Upload the document to storage if we have one
    if (docFile && clientId) {
      try {
        const filePath = `${clientId}/${Date.now()}_${docFile.name}`;
        const { error: uploadError } = await supabase.storage
          .from("client-documents")
          .upload(filePath, docFile);
        if (!uploadError) {
          const { data: { publicUrl } } = supabase.storage
            .from("client-documents")
            .getPublicUrl(filePath);
          await supabase.from("client_documents").insert({
            client_id: clientId,
            file_name: docFile.name,
            file_type: docFile.type || "application/octet-stream",
            file_url: publicUrl,
          });
        }
      } catch (err) {
        console.error("Failed to upload document to storage:", err);
      }
    }

    onSuccess();
  };

  const updateField = (key: string, val: string | boolean) => setForm(p => ({ ...p, [key]: val }));

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Document Drop Zone */}
        {!isEdit && (
          <div
            onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => docStatus !== "loading" && fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-lg p-4 text-center cursor-pointer transition-colors ${
              isDragging
                ? "border-primary bg-primary/5"
                : docStatus === "success"
                ? "border-green-500/50 bg-green-50 dark:bg-green-950/20"
                : docStatus === "error"
                ? "border-destructive/50 bg-destructive/5"
                : "border-border hover:border-muted-foreground/50"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.docx"
              className="hidden"
              onChange={handleFileSelect}
            />
            {docStatus === "idle" && (
              <div className="flex flex-col items-center gap-1.5 py-1">
                <FileText size={20} className="text-muted-foreground" />
                <span className="text-sm text-muted-foreground">Drop new client form here to auto-fill</span>
              </div>
            )}
            {docStatus === "loading" && (
              <div className="flex items-center justify-center gap-2 py-1">
                <Loader2 size={18} className="animate-spin text-primary" />
                <span className="text-sm text-muted-foreground">Reading document…</span>
              </div>
            )}
            {docStatus === "success" && (
              <div className="flex items-center justify-center gap-2 py-1">
                <CheckCircle2 size={18} className="text-green-600" />
                <span className="text-sm text-green-700 dark:text-green-400">{docFile?.name}</span>
              </div>
            )}
            {docStatus === "error" && (
              <div className="flex items-center justify-center gap-2 py-1">
                <AlertCircle size={18} className="text-destructive" />
                <span className="text-sm text-destructive">{docError}</span>
              </div>
            )}
          </div>
        )}

        <div><Label>Company *</Label><Input value={form.company} onChange={e => updateField("company", e.target.value)} required /></div>
        {similarClients.length > 0 && (
          <div role="alert" className="rounded-lg border border-amber-500/60 bg-amber-50 dark:bg-amber-950/20 p-3 text-sm space-y-1.5">
            <p className="font-medium">You may already have this client:</p>
            {similarClients.slice(0, 5).map(c => (
              <div key={c.id} className="flex items-center justify-between gap-3">
                <span>{c.company} <span className="text-muted-foreground">({c.archived ? "Archived" : "Active"})</span></span>
                <a href={`/clients/${c.id}`} target="_blank" rel="noreferrer" className="underline shrink-0">Open</a>
              </div>
            ))}
          </div>
        )}

        <AddressFields
          label="Mailing Address"
          street={form.street_address}
          city={form.city}
          state={form.state}
          zip={form.zip}
          onChange={(f, v) => updateField(f, v)}
          streetField="street_address"
          cityField="city"
          stateField="state"
          zipField="zip"
        />

        <AddressFields
          label="Billing Address"
          street={form.billing_street}
          city={form.billing_city}
          state={form.billing_state}
          zip={form.billing_zip}
          onChange={(f, v) => updateField(f, v)}
          streetField="billing_street"
          cityField="billing_city"
          stateField="billing_state"
          zipField="billing_zip"
        />

        <Collapsible defaultOpen>
          <CollapsibleTrigger className="flex items-center gap-2 w-full text-sm font-medium py-2 hover:text-foreground transition-colors [&[data-state=open]>svg]:rotate-180">
            Primary Contact
            <ChevronDown size={14} className="transition-transform duration-200" />
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-3 pt-1">
            <div><Label>Name *</Label><Input value={form.orders_contact_name} onChange={e => updateField("orders_contact_name", e.target.value)} required /></div>
            <div><Label>Email</Label><Input type="text" value={form.orders_email} onChange={e => updateField("orders_email", e.target.value)} /></div>
            <div><Label>Phone</Label><Input value={form.orders_phone} onChange={e => updateField("orders_phone", e.target.value)} /></div>
          </CollapsibleContent>
        </Collapsible>

        <Collapsible defaultOpen>
          <CollapsibleTrigger className="flex items-center gap-2 w-full text-sm font-medium py-2 hover:text-foreground transition-colors [&[data-state=open]>svg]:rotate-180">
            Accounts Payable Contact
            <ChevronDown size={14} className="transition-transform duration-200" />
          </CollapsibleTrigger>
          <p className="text-xs text-muted-foreground -mt-1 mb-1">Leave blank if same as Primary Contact</p>
          <CollapsibleContent className="space-y-3 pt-1">
            <div><Label>Name</Label><Input value={form.ap_contact_name} onChange={e => updateField("ap_contact_name", e.target.value)} /></div>
            <div><Label>Email</Label><Input type="text" value={form.ap_email} onChange={e => updateField("ap_email", e.target.value)} /></div>
            <div><Label>Phone</Label><Input value={form.ap_phone} onChange={e => updateField("ap_phone", e.target.value)} /></div>
          </CollapsibleContent>
        </Collapsible>

        <label className="flex items-center gap-2">
          <Checkbox checked={form.form_signed} onCheckedChange={v => updateField("form_signed", !!v)} />
          <span className="text-sm">Form Signed</span>
        </label>
        <Button type="submit" disabled={createClient.isPending || updateClient.isPending} className="w-full">
          {isEdit ? "Save Changes" : (createClient.isPending ? "Creating..." : similarClients.length > 0 ? "Add Anyway (may be a duplicate)" : "Add Client")}
        </Button>
      </form>

    </>
  );
}
