import { Link } from "react-router-dom";
import { usePageFocus } from "../hooks/usePageFocus.js";
import { EmptyState } from "../components/StateBox.jsx";

export default function NotFoundPage() {
  usePageFocus("Page not found");
  return (
    <>
      <h2 tabIndex={-1} className="visually-hidden">Page not found</h2>
    <EmptyState title="That page does not exist." actions={<Link className="button" to="/">Back to study groups</Link>}>
      Check the address, or go back to the list of groups.
    </EmptyState>
    </>
  );
}
