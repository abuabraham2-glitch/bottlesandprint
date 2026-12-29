import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { findSimilarClients, similarCompanyName } from "@/lib/clientMatch";

const h = vi.hoisted(() => ({ create: vi.fn(), clients: [] as any[] }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/quickbooks", () => ({ pushClientToMoneySlate: vi.fn() }));
vi.mock("@/lib/data", () => ({
  useClients: () => ({ data: h.clients }),
  useOrders: () => ({ data: [] }),
  useCreateClient: () => ({ mutateAsync: h.create, isPending: false }),
  useUpdateClient: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteClient: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
import { ClientForm } from "@/pages/Clients";

vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });

describe("similarCompanyName", () => {
  it.each([
    ["Mazdatrix", "MazdaTrix"], ["Aqua-Tri", "Aqua Tri"], ["Peek Pkg", "Peek Packaging"], ["H & P Sales", "H&P Sales"],
    ["Briana, LLC", "Briana"], ["Parian Spirits", "Parian Spirit"], ["Gaellle Organic", "Gaelle Organic"],
    ["Phantom Research", "Phantom Research Labs"], ["City Farm", "The City Farm"], ["Fat Moon", "Fat and The Moon"],
    ["Good Boy Bob", "Goodboybob Coffee"], ["Plam Springs Aloe", "Palm Springs Aloe"],
  ])("%s matches %s", (a, b) => expect(similarCompanyName(a, b)).toBe(true));

  it.each([
    ["Peek Packaging", "K1 Packaging"], ["Skin Nutrition", "Skin and Senses"], ["Beauty 21", "Beauty Society"],
    ["Torco", "Trico"], ["Packaging", "Peek Packaging"], ["", "Berlin"], ["The", "The Now"],
  ])("%s does not match %s", (a, b) => expect(similarCompanyName(a, b)).toBe(false));
});

describe("findSimilarClients by email", () => {
  const berlin = { id: "1", company: "Berlin", email: "invoices@berlinpackaging.com" };
  const free = { id: "2", company: "Free Of", orders_email: "someone@gmail.com, other@gmail.com" };
  it("matches a shared company domain, but not a shared gmail.com", () => {
    expect(findSimilarClients({ company: "X", orders_email: "new.rep@BerlinPackaging.com" }, [berlin, free])).toEqual([berlin]);
    expect(findSimilarClients({ company: "X", orders_email: "new@gmail.com" }, [berlin, free])).toEqual([]);
    expect(findSimilarClients({ company: "X", ap_email: "other@gmail.com" }, [berlin, free])).toEqual([free]);
  });
});

describe("Add Client form", () => {
  beforeEach(() => {
    h.create.mockReset().mockResolvedValue({ id: "new" });
    h.clients = [{ id: "9", company: "Solawave", archived: true }];
  });
  const show = (initialData?: any) =>
    render(<MemoryRouter><ClientForm onSuccess={vi.fn()} initialData={initialData} /></MemoryRouter>);
  const company = () => document.querySelector("input[required]") as HTMLInputElement;

  it("warns about an archived match and still lets you add", async () => {
    show();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.change(company(), { target: { value: "Sola Wave" } });
    expect(screen.getByRole("alert").textContent).toContain("Solawave (Archived)");
    expect(screen.getByRole("link", { name: "Open" }).getAttribute("href")).toBe("/clients/9");
    fireEvent.submit(document.querySelector("form")!);
    await vi.waitFor(() => expect(h.create).toHaveBeenCalledTimes(1));
  });
  it("stays quiet for a new name", () => {
    show();
    fireEvent.change(company(), { target: { value: "Brand New Co" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Add Client" })).toBeTruthy();
  });
  it("never warns when editing", () => {
    show(h.clients[0]);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
