import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const h = vi.hoisted(() => ({
  orders: [] as any[],
  items: [] as any[],
  updates: [] as any[],
  push: vi.fn(),
  failOn: [] as string[],
  status: vi.fn(),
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
vi.mock("@/lib/quickbooks", () => ({ pushToMoneySlate: h.push, getMoneySlateStatus: h.status }));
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
    useUpdateOrder: () => ({ mutateAsync: async (u: any) => {
        if (h.failOn.includes(u.id)) throw new Error("not saved");
        h.updates.push(u);
      },
    }),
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
import { createRequestId, docStatus, ordersOnSameInvoice, ordersOnSamePo, stageEmailContact, todayPacific } from "@/lib/orderAccounting";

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
const live = (over: any = {}) => ({ found: true, sent: false, sentAt: null, paid: false, ...over });
const button = (name: string | RegExp) => screen.getByRole("button", { name });

beforeEach(() => {
  vi.clearAllMocks();
  h.orders = [order()];
  h.items = [item("o1")];
  h.updates = [];
  h.failOn = [];
  h.push.mockResolvedValue({ number: "1379", existing: false });
  h.email.mockResolvedValue(undefined);
  h.status.mockResolvedValue(live());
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
    expect(h.push.mock.calls[0][0]).toMatchObject({ action: "create_invoice", client_external_id: "c1", request_id: "invoice:o1:after:none" });
    expect(h.push.mock.calls[0][0]).not.toHaveProperty("invoice_number"); // Money Slate makes the number
    expect(h.push.mock.calls[0][0].lines).toEqual([
      { product: "Print", item_index: 0, quantity: 50, rate: 6.5 },
      { product: "Film", quantity: 1, rate: 75 },
      { product: "Screen", quantity: 1, rate: 150 },
    ]);
    expect(h.updates[0]).toEqual({ id: "o1", invoiced: true, invoice_num: "1379", invoice_reviewed: false });
  });

  it("does not claim an invoice exists when Money Slate did not confirm it", async () => {
    h.push.mockResolvedValue(null);
    open();
    fireEvent.click(button("Create Invoice"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
    expect(h.toast.error.mock.calls[0][0]).toMatch(/Invoice was not confirmed.*will not make a second one/);
    expect(h.updates).toEqual([]);
  });

  it("asks before making a second one", async () => {
    h.orders = [order({ invoice_num: "1378", invoiced: true, vendor_po: "1389", vendor_po_reviewed: true })];
    open();
    expect(await screen.findByText("Not sent yet")).toBeInTheDocument();
    expect(screen.getByText("Marked done")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Create again" })[0]);
    expect(screen.getByText("Vendor PO 1389 already exists")).toBeInTheDocument();
    expect(h.push).not.toHaveBeenCalled();
    fireEvent.click(button("Create a new one"));
    await waitFor(() => expect(h.updates).toEqual([{ id: "o1", vendor_po: "1379", vendor_po_reviewed: false }]));
    expect(h.push.mock.calls[0][0]).toMatchObject({ action: "create_vendor_po", request_id: "po:o1:after:1389" });
    expect(h.push.mock.calls[0][0]).not.toHaveProperty("internal_po_number");
  });

  it("sends the same request again after a lost reply, even after a page refresh", async () => {
    h.push.mockResolvedValueOnce(null);
    const view = open();
    fireEvent.click(button("Create Vendor PO"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
    view.unmount();
    h.push.mockResolvedValueOnce({ number: "1392", existing: true });
    open();
    fireEvent.click(button("Create Vendor PO"));
    await waitFor(() => expect(h.updates).toEqual([{ id: "o1", vendor_po: "1392", vendor_po_reviewed: false }]));
    expect(h.push.mock.calls[1][0].request_id).toBe(h.push.mock.calls[0][0].request_id);
  });

  it("says the number exists when it could not be saved here", async () => {
    h.failOn = ["o1"];
    open();
    fireEvent.click(button("Create Vendor PO"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
    expect(h.toast.error.mock.calls[0][0]).toMatch(/Vendor PO 1379 is in Money Slate.*will not make a second one/);
  });

  it("names a request by its orders and current number", () => {
    expect(createRequestId("invoice", ["b", "a"], null)).toBe("invoice:a,b:after:none");
    expect(createRequestId("invoice", ["a", "b"], "")).toBe("invoice:a,b:after:none");
    expect(createRequestId("invoice", ["a", "b"], "1379")).toBe("invoice:a,b:after:1379");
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
    expect(h.push.mock.calls[0][0].request_id).toBe("invoice:o1,o2:after:none");
  });

  it("names the order that missed the number, and still saves the others", async () => {
    h.failOn = ["o1"];
    open();
    fireEvent.click(button("Create Combined Invoice"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
    expect(h.updates.map((u) => u.id)).toEqual(["o2"]);
    expect(h.toast.error.mock.calls[0][0]).toMatch(/Invoice 1379 was made.*not saved on: Mist\..*type 1379/);
  });

  it("stops if one of the orders has no items", async () => {
    h.items = [item("o1")];
    open();
    fireEvent.click(button("Create Combined Invoice"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith('The order "Balm" has no items. Add one, then try again.'));
    expect(h.push).not.toHaveBeenCalled();
  });

  it("are all updated when their one invoice is sent and paid", async () => {
    h.orders[0].invoice_num = h.orders[1].invoice_num = "1379";
    h.status.mockResolvedValue(live({ sent: true, paid: true }));
    open();
    await waitFor(() => expect(h.updates).toHaveLength(2));
    expect(h.updates).toEqual([
      { id: "o1", invoice_reviewed: true, paid: true },
      { id: "o2", invoice_reviewed: true, paid: true },
    ]);
  });

  it("never bills an order that was handled outside the app", () => {
    const a = order() as any;
    expect(ordersOnSameInvoice(a, [order({ id: "o9", invoice_reviewed: true }) as any])).toEqual([a]);
    expect(ordersOnSamePo(order({ client_po: null }) as any, h.orders)).toEqual([]);
  });
});

describe("sent status from Money Slate", () => {
  it("has no review boxes, shows the California date it was sent, and saves it on the order", async () => {
    h.orders = [order({ vendor_po: "1390", invoice_num: "1379" })];
    h.status.mockImplementation(async (kind: string) =>
      kind === "po" ? live({ sent: true, sentAt: "2026-12-28T05:00:00Z" }) : live(),
    );
    open();
    expect(await screen.findByText("Sent 12/27")).toBeInTheDocument(); // 9pm on Dec 27 in California
    expect(screen.getByText("Not sent yet")).toBeInTheDocument();
    expect(screen.queryByText(/reviewed in Money Slate/)).toBeNull();
    expect(h.status.mock.calls).toEqual([["po", "1390"], ["invoice", "1379"]]);
    await waitFor(() => expect(h.updates).toEqual([{ id: "o1", vendor_po_reviewed: true }]));
  });

  it("does not ask when there is nothing to ask about", () => {
    open();
    expect(h.status).not.toHaveBeenCalled();
  });

  it("asks again at the moment of moving, so a PO sent a second ago goes straight through", async () => {
    h.orders = [order({ stage: "preflight", vendor_po: "1390" })];
    open();
    await screen.findByText("Not sent yet");
    h.status.mockResolvedValue(live({ sent: true }));
    fireEvent.click(button("Move to WIP"));
    await waitFor(() => expect(h.updates.some((u) => u.stage === "wip")).toBe(true));
    expect(screen.queryByText("Vendor PO 1390 not sent")).toBeNull();
  });

  it("stops an unsent PO, and Cancel changes nothing", async () => {
    h.orders = [order({ stage: "preflight", vendor_po: "1390" })];
    open();
    fireEvent.click(button("Move to WIP"));
    expect(await screen.findByText("Vendor PO 1390 not sent")).toBeInTheDocument();
    fireEvent.click(button("Cancel"));
    expect(h.updates).toEqual([]);
  });

  it("never leaves an order stuck: sent another way, no invoice, or Money Slate down", async () => {
    h.orders = [order()];
    const view = open();
    fireEvent.click(button("Mark Completed"));
    expect(await screen.findByText("No invoice yet")).toBeInTheDocument();
    fireEvent.click(button("I sent it another way"));
    await waitFor(() => expect(h.updates).toEqual([{ id: "o1", invoice_reviewed: true }, { id: "o1", stage: "completed" }]));
    view.unmount();
    h.updates = [];
    h.status.mockRejectedValue(new Error("down"));
    h.orders = [order({ stage: "preflight", vendor_po: "1390" })];
    open();
    expect(await screen.findByText("Could not check Money Slate")).toBeInTheDocument();
    fireEvent.click(button("Move to WIP"));
    fireEvent.click(await screen.findByRole("button", { name: "I sent it another way" }));
    await waitFor(() => expect(h.updates.map((u) => u.stage ?? u.vendor_po_reviewed)).toEqual([true, "wip"]));
  });

  it("never turns sent back off", async () => {
    h.orders = [order({ vendor_po: "1", vendor_po_reviewed: true, invoice_num: "2", invoice_reviewed: true })];
    open();
    await waitFor(() => expect(h.status).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 30));
    expect(h.updates).toEqual([]);
  });

  it("uses plain words for every case", () => {
    expect(docStatus(null, false, undefined).text).toBe("Not created yet");
    expect(docStatus(null, true, undefined).text).toBe("Handled outside the app");
    expect(docStatus("1", false, undefined).text).toBe("Checking…");
    expect(docStatus("1", false, live({ found: false })).text).toBe("Not found in Money Slate");
    expect(docStatus("1", false, live({ sent: true })).text).toBe("Sent");
  });
});

describe("paid always follows Money Slate", () => {
  const paidOrder = (over: any = {}) => order({ invoice_num: "1380", invoice_reviewed: true, ...over });
  const settle = () => new Promise((r) => setTimeout(r, 40));

  it("cannot be ticked by hand", async () => {
    h.orders = [paidOrder()];
    open();
    const row = (await screen.findByRole("button", { name: "UNPAID — check" })).parentElement!;
    expect(row.querySelector('[role="checkbox"]')).toBeNull();
  });

  it("offers nothing to check before there is an invoice", () => {
    open();
    expect(screen.getByText("UNPAID — no invoice yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "UNPAID — check" })).toBeNull();
  });

  it("says still unpaid when the red words are clicked, and changes nothing", async () => {
    h.orders = [paidOrder()];
    h.status.mockResolvedValue(live({ status: "draft" }));
    open();
    await screen.findByText("Marked done");
    fireEvent.click(button("UNPAID — check"));
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith("Still unpaid in Money Slate (status: draft)."));
    expect(h.updates).toEqual([]);
  });

  it("turns on when the red words find it paid, and says so once", async () => {
    h.orders = [paidOrder()];
    open();
    await screen.findByText("Marked done");
    h.status.mockResolvedValue(live({ sent: true, paid: true, status: "paid" }));
    fireEvent.click(button("UNPAID — check"));
    await waitFor(() => expect(h.updates).toEqual([{ id: "o1", paid: true }]));
    expect(h.toast.success).toHaveBeenCalledTimes(1);
  });

  it("turns off, with a message, when Money Slate says it is not paid", async () => {
    h.orders = [paidOrder({ paid: true })];
    open();
    await waitFor(() => expect(h.updates).toEqual([{ id: "o1", paid: false }]));
    expect(h.toast.warning.mock.calls[0][0]).toBe("Invoice 1380 is not paid in Money Slate, so this order is marked unpaid.");
  });

  it("is left alone when Money Slate is down, has no such invoice, or there is no invoice number", async () => {
    h.orders = [paidOrder({ paid: true })];
    h.status.mockRejectedValue(new Error("down"));
    let view = open();
    await settle();
    view.unmount();
    h.status.mockResolvedValue(live({ found: false }));
    view = open();
    await settle();
    view.unmount();
    h.orders = [order({ paid: true })];
    open();
    await settle();
    expect(screen.getByText("PAID")).toBeInTheDocument();
    expect(h.updates).toEqual([]);
  });

  it("shows the reason when the check fails", async () => {
    h.orders = [paidOrder()];
    h.status.mockRejectedValue(new Error("Money Slate refused the key"));
    open();
    await screen.findByText("Marked done");
    fireEvent.click(button("UNPAID — check"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Could not check status: Money Slate refused the key"));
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
    h.status.mockResolvedValue(live({ sent: true, paid: true }));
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
