import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EmptyState, ErrorState, LoadingState } from "../components/StateBox.jsx";

describe("list states", () => {
  it("announces loading politely", () => {
    render(<LoadingState label="Loading study groups…" />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading study groups…");
  });

  it("announces an error as an alert and lets the user retry", async () => {
    const retry = vi.fn();
    render(<ErrorState title="Could not load." error={new Error("Could not reach the server.")} onRetry={retry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Could not reach the server.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalled();
  });

  it("explains an empty list and offers next steps", () => {
    render(<EmptyState title="No groups match your search." actions={<button>Clear filters</button>}>Try different filters.</EmptyState>);
    expect(screen.getByText("No groups match your search.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeInTheDocument();
  });
});
