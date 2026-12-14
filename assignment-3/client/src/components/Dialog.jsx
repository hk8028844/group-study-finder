import { useEffect, useRef } from "react";

/**
 * A thin wrapper around the native <dialog> element. The browser traps focus inside it,
 * closes it on Escape and puts focus back where it was, so none of that is written by hand.
 */
export default function Dialog({ open, onClose, labelledBy, describedBy, children }) {
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} aria-labelledby={labelledBy} aria-describedby={describedBy} onClose={onClose}>
      {open ? children : null}
    </dialog>
  );
}
