export function Toast({ toast, onDismiss }) {
  if (!toast) return null;
  return (
    <div className="metro-toast" role="status">
      <span>{toast.message}</span>
      <div className="row-wrap">
        {toast.actionLabel && (
          <button
            type="button"
            className="metro-btn metro-btn-primary"
            onClick={() => {
              toast.onAction?.();
              onDismiss();
            }}
          >
            {toast.actionLabel}
          </button>
        )}
        <button type="button" className="metro-btn" onClick={onDismiss}>
          Close
        </button>
      </div>
    </div>
  );
}
