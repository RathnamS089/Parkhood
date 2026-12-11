// @vitest-environment jsdom
import "./setup";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ScratchCard } from "@/components/driver/scratch-card";
import type { ScratchCard as Card } from "@shared/driver/types";

// jsdom has no canvas: the cover just doesn't paint, which is fine for these checks.
HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement["getContext"];

const card: Card = {
  id: "c1", kind: "cashback", booking_id: "b1", booking_reference: "PF-AB12", title: "Driveway near Manipal Hospital",
  scratched: false, amount_paise: null, status: "pending", created_at: "2027-01-11T02:35:00.000Z", unlocked_at: null, expires_at: null,
};

describe("ScratchCard", () => {
  it("keeps the amount out of the page until it's opened, then reveals it from the keyboard", async () => {
    const onScratch = vi.fn(async () => ({ ...card, scratched: true, amount_paise: 1_200 }));
    const onRevealed = vi.fn();
    render(<ScratchCard card={card} onScratch={onScratch} onRevealed={onRevealed} />);
    expect(screen.queryByText("₹12")).toBeNull();
    const cover = screen.getByRole("button", { name: /Scratch card for Driveway near Manipal Hospital/ });
    cover.focus();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByText("₹12")).toBeInTheDocument();
    expect(screen.getByText("Unlocks after you check out")).toBeInTheDocument();
    expect(onScratch).toHaveBeenCalledWith("c1");
    expect(onRevealed).toHaveBeenCalledWith(expect.objectContaining({ amount_paise: 1_200 }));
  });

  it("shows an opened card without a cover", () => {
    render(<ScratchCard card={{ ...card, scratched: true, amount_paise: 2_500, kind: "welcome", status: "available", expires_at: "2027-07-10T00:00:00.000Z" }} onScratch={vi.fn()} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("₹25")).toBeInTheDocument();
    expect(screen.getByText("Welcome gift")).toBeInTheDocument();
    expect(screen.getByText(/use by 10 Jul 2027/)).toBeInTheDocument();
  });
});
