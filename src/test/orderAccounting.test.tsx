import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const h = vi.hoisted(() => ({
  orders: [] as any[],
  items: [] as any[],
  updates: [] as any[],
  push: vi.fn(),
  seq: vi.fn(),
  email: vi.fn(),
  lastRun: vi.fn(),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        in: (_: string, ids: string[]) => ({
          order: async () => ({ data: h.items.filter((i) => ids.includes(i.order_id)), error: null }),
        }),
      }),
    }),
  },
}));
vi.mock("@/lib/quickbooks", () => ({ pushToMoneySlate: h.push, getNextSequenceNumber: h.seq }));
vi.mock("@/lib/emailData", () => ({
  sendStageEmail: h.email,
  getCompletedStageEmail: (name: string) => ({ subject: "Complete", body: name }),
  getShipStageEmail: (name: string) => ({ subject: "Ship", body: name }),
}));
vi.mock("@/lib/data", () => {
  const idle = () => ({ mutateAsync: vi.fn(), mutate: vi.fn(), isPending: false });
  return {
    useOrder: (id: string) => ({ data: h.orders.find((o) => o.id === id), isLoading: false }),
    useOrders: () => ({ data: h.orders }),
    useOrderItems: (id: string) => ({ data: h.items.filter((i) => i.order_id === id) }),
    useOrderDocuments: () => ({ data: [] }),
    useUpdateOrder: () => ({ mutateAsync: async (u: any) => void h.updates.push(u) }),
    useUploadDocument: idle,
    useArchiveOrder: idle,
    useRenameDocument: idle,
    useDeleteDocument: idle,
    useUpdateOrderItem: idle,
    useDeleteOrderItem: idle,
    getNextBolNumber: vi.fn(),
    updateCatalogLastRun: h.lastRun,
    getSignedUrl: vi.fn(),
    extractStoragePath: (s: string) => s,
  };
});

import OrderDetail from "@/pages/OrderDetail";
import { docStatus, ordersOnSameInvoice, ordersOnSamePo, stageEmailContact, todayPacific } from "@/lib/orderAccounting";

const client = { id: "c1", company: "Test Co", orders_email: "orders@test.co", orders_contact_name: "Olive" };
const order = (over: any = {}) => ({
  id: "o1", client_id: "c1", clients: client, item_name: "Mist", client_po: "1234", vendor_po: null, invoice_num: null,
  invoiced: false, invoice_reviewed: false, vendor_po_reviewed: false, stage: "wip", archived: false, paid: false,
  shipped: false, date_entered: "2026-12-26", created_at: "2026-12-26", quantity: 50, num_colors: 1, ...over,
});
const item = (order_id: string, over: any = {}) => ({
  id: `i-${order_id}-${over.item_name ?? ""}`, order_id, item_name: "Mist", bottle_type: "Jar", bottle_size: "9oz",
  material: "HDPE", bottle_color: "White", num_colors: 1, quantity: 50, ...over,
});
const open = (id = "o1") =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[`/orders/${id}`]}>
        <Routes><Route path="/orders/:id" element={<OrderDetail />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
const button = (name: string | RegExp) => screen.getByRole("button", { name });

beforeEach(() => {
  vi.clearAllMocks();
  h.orders = [order()];
  h.items = [item("o1")];
  h.updates = [];
  h.push.mockResolvedValue(true);
  h.seq.mockResolvedValue(1379);
  h.email.mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
  Element.prototype.scrollIntoView = vi.fn(); // the test browser has no scrolling, and the dropdown needs it
});
afterEach(() => vi.useRealTimers());

describe("one button for the invoice and the vendor PO", () => {
  it("creates the invoice in one click, at any stage, and saves the number after Money Slate confirms", async () => {
    h.orders = [order({ stage: "preflight" })];
    open();
    expect(screen.queryByText("Invoice Early")).toBeNull();
    expect(screen.getAllByText("Not created yet")).toHaveLength(2);
    fireEvent.click(button("Create Invoice"));
    fireEvent.click(screen.getAllByRole("button", { name: /Creating|Create Invoice/ })[0]);
    await waitFor(() => expect(h.updates).toHaveLength(1));
    expect(h.push).toHaveBeenCalledTimes(1);
    expect(h.push.mock.calls[0][0]).toMatchObject({ action: "create_invoice", client_external_id: "c1", invoice_number: "1379" });
    expect(h.push.mock.calls[0][0].lines).toEqual([
      { product: "Print", item_index: 0, quantity: 50, rate: 6.5 },
      { product: "Film", quantity: 1, rate: 75 },
      { product: "Screen", quantity: 1, rate: 150 },
    ]);
    expect(h.updates[0]).toEqual({ id: "o1", invoiced: true, invoice_num: "1379", invoice_reviewed: false });
  });

  it("does not claim an invoice exists when Money Slate did not confirm it", async () => {
    h.push.mockResolvedValue(false);
    open();
    fireEvent.click(button("Create Invoice"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
    expect(h.toast.error.mock.calls[0][0]).toMatch(/Invoice 1379 was not confirmed/);
    expect(h.updates).toEqual([]);
  });

  it("asks before making a second one", async () => {
    h.orders = [order({ invoice_num: "1378", invoiced: true, vendor_po: "1389", vendor_po_reviewed: true })];
    open();
    expect(screen.getByText("Needs review")).toBeInTheDocument();
    expect(screen.getByText("Reviewed")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Create again" })[0]);
    expect(screen.getByText("Vendor PO 1389 already exists")).toBeInTheDocument();
    expect(h.push).not.toHaveBeenCalled();
    fireEvent.click(button("Create a new one"));
    await waitFor(() => expect(h.updates).toEqual([{ id: "o1", vendor_po: "1379", vendor_po_reviewed: false }]));
    expect(h.push.mock.calls[0][0]).toMatchObject({ action: "create_vendor_po", internal_po_number: "1379" });
  });
});

describe("orders that share a client PO", () => {
  beforeEach(() => {
    h.orders = [
      order(),
      order({ id: "o2", item_name: "Balm" }),
      order({ id: "o3", client_id: "c2", item_name: "Someone else's order" }),
      order({ id: "o4", invoice_num: "1370", item_name: "Already billed" }),
    ];
    h.items = [item("o1"), item("o2", { item_name: "Balm" }), item("o3"), item("o4")];
  });

  it("puts them on one invoice, never another client's or one already billed", async () => {
    open();
    fireEvent.click(button("Create Combined Invoice"));
    await waitFor(() => expect(h.updates).toHaveLength(2));
    expect(h.push).toHaveBeenCalledTimes(1);
    expect(h.push.mock.calls[0][0].items.map((i: any) => i.item_name)).toEqual(["Mist", "Balm"]);
    expect(h.updates.map((u) => [u.id, u.invoice_num])).toEqual([["o1", "1379"], ["o2", "1379"]]);
  });

  it("stops if one of the orders has no items", async () => {
    h.items = [item("o1")];
    open();
    fireEvent.click(button("Create Combined Invoice"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith('The order "Balm" has no items. Add one, then try again.'));
    expect(h.push).not.toHaveBeenCalled();
  });

  it("can be reviewed once for all of them, then completed", async () => {
    h.orders[0].invoice_num = h.orders[1].invoice_num = "1379";
    const view = open();
    fireEvent.click(screen.getByLabelText("Invoice reviewed in Money Slate"));
    await waitFor(() => expect(h.updates).toHaveLength(2));
    expect(h.updates).toEqual([{ id: "o1", invoice_reviewed: true }, { id: "o2", invoice_reviewed: true }]);
    view.unmount();
    h.updates = [];
    h.orders[0].invoice_reviewed = true;
    open();
    fireEvent.click(button("Mark Completed"));
    await waitFor(() => expect(h.updates).toEqual([{ id: "o1", stage: "completed" }]));
  });

  it("never bills an order that was reviewed without a number", () => {
    const a = order() as any;
    expect(ordersOnSameInvoice(a, [order({ id: "o9", invoice_reviewed: true }) as any])).toEqual([a]);
    expect(ordersOnSamePo(order({ client_po: null }) as any, h.orders)).toEqual([]);
    expect(docStatus(null, true)).toBe("Reviewed, no number");
  });
});

describe("stage emails", () => {
  it("reach a client added with the current form, and update Last Run for every item", async () => {
    h.orders = [order({ invoice_num: "1379", invoice_reviewed: true })];
    h.items = [item("o1"), item("o1", { item_name: "Balm" })];
    open();
    fireEvent.click(button("Mark Completed"));
    await waitFor(() => expect(h.email).toHaveBeenCalledTimes(1));
    expect(h.email.mock.calls[0][0]).toMatchObject({ to_email: "orders@test.co", to_name: "Olive" });
    expect(h.lastRun.mock.calls).toEqual([["c1", "Mist"], ["c1", "Balm"]]);
  });

  it("are not sent again when an order is moved back", async () => {
    h.orders = [order({ stage: "to_ship", paid: true, invoice_num: "1379", invoice_reviewed: true })];
    open();
    fireEvent.click(button("Move Back"));
    fireEvent.click(await screen.findByRole("combobox"));
    fireEvent.click(await screen.findByRole("option", { name: "Completed" }));
    fireEvent.click(await screen.findByRole("button", { name: "Move Back to Completed" }));
    await waitFor(() => expect(h.updates).toEqual([{ id: "o1", stage: "completed" }]));
    expect(h.email).not.toHaveBeenCalled();
    expect(h.lastRun).not.toHaveBeenCalled();
  });

  it("say so when there is no email on file", async () => {
    h.orders = [order({ invoice_num: "1379", invoice_reviewed: true, clients: { id: "c1", company: "Test Co" } })];
    open();
    fireEvent.click(button("Mark Completed"));
    await waitFor(() => expect(h.toast.warning).toHaveBeenCalled());
    expect(h.toast.warning.mock.calls[0][0]).toBe("No email on file for Test Co, so no completion email was sent.");
    expect(h.email).not.toHaveBeenCalled();
  });

  it("picks accounts payable first only for the completion email, and still knows the old field", () => {
    const c = { ...client, ap_email: "ap@test.co", ap_contact_name: "Ann", email: "old@test.co" };
    expect(stageEmailContact(c, "completed")).toEqual({ email: "ap@test.co", name: "Ann" });
    expect(stageEmailContact(c, "to_ship")).toEqual({ email: "orders@test.co", name: "Olive" });
    expect(stageEmailContact({ company: "Old Co", email: "old@test.co" }, "to_ship")).toEqual({ email: "old@test.co", name: "Old Co" });
  });
});

it("uses the California date on New Year's Eve", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-01T01:30:00Z")); // 5:30pm on Dec 31 in California
  expect(todayPacific()).toBe("2026-12-31");
  vi.setSystemTime(new Date("2026-07-02T06:30:00Z")); // 11:30pm on Jul 1, daylight time
  expect(todayPacific()).toBe("2026-07-01");
});
