import Dialog from "./Dialog.jsx";

export default function ConfirmDialog({ open, title, text, confirmLabel, cancelLabel = "Keep it", busy = false, onConfirm, onCancel }) {
  return (
    <Dialog open={open} onClose={onCancel} labelledBy="confirm-title" describedBy="confirm-text">
      <div className="dialog-form">
        <h2 id="confirm-title">{title}</h2>
        <p id="confirm-text">{text}</p>
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onCancel} autoFocus>{cancelLabel}</button>
          <button type="button" className="button danger" onClick={onConfirm} disabled={busy} aria-busy={busy || undefined}>
            {busy ? "Deleting\u2026" : confirmLabel}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
