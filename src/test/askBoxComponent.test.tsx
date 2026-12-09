import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AskBox } from "@/components/inbox/AskBox";
import type { AskThread } from "@/lib/askBox";

const th = (o: Partial<AskThread> & { id: string }): AskThread => ({
  bucket: "GENERAL", name: "Pat", subject: "Hello", waitHours: 2, red: false, followUp: false, lastInboundMs: null, ...o,
});
const TUE = new Date(2026, 11, 8, 15, 0);
const FRI = new Date(2026, 11, 11, 15, 0);

describe("AskBox", () => {
  it("shows the four questions, with the day-aware label", () => {
    const { rerender } = render(<AskBox threads={[]} followUpsToApprove={0} now={TUE} onOpen={vi.fn()} onGoBucket={vi.fn()} />);
    expect(screen.getByText("What's left today?")).toBeTruthy();
    expect(screen.getByText("What should I start with?")).toBeTruthy();
    expect(screen.getByText("Anything new since this morning?")).toBeTruthy();
    expect(screen.getByText("What can wait until tomorrow?")).toBeTruthy();
    rerender(<AskBox threads={[]} followUpsToApprove={0} now={FRI} onOpen={vi.fn()} onGoBucket={vi.fn()} />);
    expect(screen.getByText("What can wait until Monday?")).toBeTruthy();
  });
  it("empty states are friendly", () => {
    render(<AskBox threads={[]} followUpsToApprove={0} now={TUE} onOpen={vi.fn()} onGoBucket={vi.fn()} />);
    fireEvent.click(screen.getByText("What's left today?"));
    expect(screen.getByText(/caught up/)).toBeTruthy();
  });
  it("answers open a thread and Close hides the panel", () => {
    const onOpen = vi.fn();
    render(<AskBox threads={[th({ id: "a", name: "Dana", bucket: "QUOTE_NEEDED", red: true })]} followUpsToApprove={0} now={TUE} onOpen={onOpen} onGoBucket={vi.fn()} />);
    fireEvent.click(screen.getByText("What should I start with?"));
    fireEvent.click(screen.getByText("Dana"));
    expect(onOpen).toHaveBeenCalledWith("a");
    fireEvent.click(screen.getByText("Close"));
    expect(screen.queryByText("Dana")).toBeNull();
  });
  it("left today breakdown goes to the bucket and to follow-ups", () => {
    const onGo = vi.fn();
    render(<AskBox threads={[th({ id: "a", bucket: "ORDER" })]} followUpsToApprove={2} now={TUE} onOpen={vi.fn()} onGoBucket={onGo} />);
    fireEvent.click(screen.getByText("What's left today?"));
    fireEvent.click(screen.getByText("Follow-ups to approve"));
    expect(onGo).toHaveBeenCalledWith("FOLLOWUPS");
  });
  it("tells the page when an answer is open and when it closes", () => {
    const onOpenChange = vi.fn();
    render(<AskBox threads={[th({ id: "a" })]} followUpsToApprove={0} now={TUE} onOpen={vi.fn()} onGoBucket={vi.fn()} onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByText("What can wait until tomorrow?"));
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByText("Close"));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });
});
