import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../api.js";
import GroupForm from "../components/GroupForm.jsx";

async function fillValid() {
  await userEvent.type(screen.getByLabelText("Course"), "CS 344");
  await userEvent.type(screen.getByLabelText("Group title"), "Fetch and async practice");
  await userEvent.selectOptions(screen.getByLabelText("Day"), "Monday");
  await userEvent.type(screen.getByLabelText("Start time"), "10:00");
  await userEvent.type(screen.getByLabelText(/Capacity/), "4");
  await userEvent.click(screen.getByLabelText("On campus"));
  await userEvent.type(screen.getByLabelText("Location or meeting link"), "Library");
}

describe("GroupForm", () => {
  it("sends numbers as numbers", async () => {
    const onSubmit = vi.fn(() => Promise.resolve());
    render(<GroupForm onSubmit={onSubmit} />);
    await fillValid();
    await userEvent.click(screen.getByRole("button", { name: "Create group" }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ course: "CS 344", capacity: 4, duration: 60, mode: "On campus" }));
  });

  it("shows the server's message next to the field and marks it invalid", async () => {
    const onSubmit = vi.fn(() => Promise.reject(new ApiError(422, "validation_failed", "Please correct the highlighted fields.", { title: "The title must be 5 to 60 characters long." })));
    render(<GroupForm onSubmit={onSubmit} />);
    await fillValid();
    await userEvent.click(screen.getByRole("button", { name: "Create group" }));
    const title = await screen.findByLabelText("Group title");
    expect(title).toHaveAttribute("aria-invalid", "true");
    expect(title).toHaveAccessibleDescription("The title must be 5 to 60 characters long.");
    expect(screen.getByRole("alert")).toHaveTextContent("Please fix the highlighted fields.");
    expect(title).toHaveFocus();
  });

  it("starts from the group's values when editing and offers Cancel", () => {
    const group = { course: "SE 315", title: "Cloud project planning", day: "Tuesday", time: "17:00", duration: 60, capacity: 4, mode: "On campus", location: "SEECS cafeteria" };
    render(<GroupForm group={group} onSubmit={() => Promise.resolve()} onCancel={() => {}} />);
    expect(screen.getByLabelText("Group title")).toHaveValue("Cloud project planning");
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel editing" })).toBeInTheDocument();
  });
});
