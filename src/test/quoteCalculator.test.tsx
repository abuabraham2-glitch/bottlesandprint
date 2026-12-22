import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import QuoteCalculator from "@/components/quote/QuoteCalculator";

const type = (label: string, value: string) => {
  const box = screen.getByLabelText(label);
  fireEvent.change(box, { target: { value } });
  fireEvent.blur(box);
};

describe("QuoteCalculator", () => {
  it("prices 4 SKUs, 2 colors, 1 shared screen from the form", () => {
    render(<QuoteCalculator />);
    expect(screen.getByLabelText("Shared screens")).toBeDisabled();
    type("Units", "2000");
    type("SKUs", "4");
    type("Shared screens", "1");
    expect(screen.getByText("$2,655")).toBeInTheDocument();
    expect(screen.getByText("$1,530")).toBeInTheDocument();
    expect(screen.getByText(/5 screens total: 1 shared by all 4 SKUs, 4 different/)).toBeInTheDocument();
  });

  it("4 colors shows TBD, then totals once a price is typed", () => {
    render(<QuoteCalculator />);
    type("Units", "2000");
    type("Colors (front + back)", "4");
    expect(screen.getAllByText("TBD")).toHaveLength(2);
    type("Price per unit", "0.90");
    expect(screen.getByText("$2,350")).toBeInTheDocument();
  });
});
