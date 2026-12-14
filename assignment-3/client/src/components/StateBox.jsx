// The three non-happy states every list needs: loading, error (with retry) and empty.

export function LoadingState({ label = "Loading\u2026" }) {
  return (
    <div className="state-box loading" role="status">
      <span className="spinner" aria-hidden="true" />
      <p>{label}</p>
    </div>
  );
}

export function ErrorState({ title, error, onRetry }) {
  return (
    <div className="state-box failed" role="alert">
      <p className="state-title">{title}</p>
      <p>{error?.message}</p>
      {onRetry && (
        <div className="empty-actions">
          <button type="button" className="button" onClick={onRetry}>Try again</button>
        </div>
      )}
    </div>
  );
}

export function EmptyState({ title, children, actions }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {children && <p>{children}</p>}
      {actions && <div className="empty-actions">{actions}</div>}
    </div>
  );
}
