import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import GroupCard from "../components/GroupCard.jsx";

const base = {
  id: "g1", course: "CS 344", title: "Web Engineering revision", day: "Tuesday", time: "16:00", duration: 90, timeRange: "16:00\u201317:30",
  mode: "On campus", location: "SEECS library", capacity: 5, memberCount: 2, seatsLeft: 3, members: ["Ayesha", "Bilal"],
  organiser: "Ayesha", isOwner: false, isMember: false, canManage: false, joinState: "open", joinNote: "",
};

function setup(overrides = {}, handlers = {}) {
  const props = { onJoin: vi.fn(), onLeave: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), ...handlers };
  render(<MemoryRouter><GroupCard group={{ ...base, ...overrides }} {...props} /></MemoryRouter>);
  return props;
}

describe("GroupCard", () => {
  it("shows the details and calls onJoin when Join is pressed", async () => {
    const { onJoin } = setup();
    expect(screen.getByText("Tuesday, 16:00\u201317:30")).toBeInTheDocument();
    expect(screen.getByText("3 of 5 seats left")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Join: Web Engineering revision" }));
    expect(onJoin).toHaveBeenCalledWith(expect.objectContaining({ id: "g1" }));
  });

  it("disables Join for a full group", () => {
    setup({ joinState: "full", seatsLeft: 0, memberCount: 5, joinNote: "This group is full." });
    expect(screen.getByRole("button", { name: "Full: Web Engineering revision" })).toBeDisabled();
    expect(screen.getByText("This group is full.")).toBeInTheDocument();
  });

  it("disables Join for a clash and links the button to the explanation", () => {
    setup({ joinState: "clash", joinNote: 'Overlaps with your group "Cloud project planning" (Tuesday, 17:00\u201318:00).' });
    const button = screen.getByRole("button", { name: "Join: Web Engineering revision" });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(/Overlaps with your group/);
  });

  it("offers Leave to a member", async () => {
    const { onLeave } = setup({ joinState: "joined", isMember: true, joinNote: "You are in this group." });
    await userEvent.click(screen.getByRole("button", { name: "Leave: Web Engineering revision" }));
    expect(onLeave).toHaveBeenCalled();
  });

  it("shows Edit and Delete only when the server says the user can manage the group", () => {
    const { unmount } = render(<MemoryRouter><GroupCard group={base} onJoin={() => {}} /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: /Edit:/ })).not.toBeInTheDocument();
    unmount();
    setup({ canManage: true, isOwner: true });
    expect(screen.getByRole("button", { name: "Edit: Web Engineering revision" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete: Web Engineering revision" })).toBeInTheDocument();
  });

  it("renders script text as plain text", () => {
    setup({ title: "<img src=x onerror=alert(1)>" });
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent("<img src=x onerror=alert(1)>");
    expect(document.querySelector("img")).toBeNull();
  });
});
