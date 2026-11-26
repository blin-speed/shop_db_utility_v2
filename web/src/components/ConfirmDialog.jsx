import { useState } from 'react';

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  requireReason = false,
  reasonPlaceholder = '',
  requireTextMatch = '',
  confirmDisabled = false,
  children,
  onConfirm,
  onCancel,
}) {
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');

  if (!open) return null;

  const reasonMissing = requireReason && !reason.trim();
  const matchMissing = requireTextMatch && typed.trim() !== requireTextMatch;
  const disabled = confirmDisabled || reasonMissing || matchMissing;

  const handleConfirm = () => {
    const r = reason.trim();
    setReason('');
    setTyped('');
    onConfirm(r);
  };

  const handleCancel = () => {
    setReason('');
    setTyped('');
    onCancel();
  };

  return (
    <div className="metro-backdrop" role="dialog" aria-modal="true">
      <div className="metro-dialog stack-md">
        <h2 style={{ margin: 0, fontSize: 18 }}>{title}</h2>
        {message && <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>{message}</p>}
        {children}
        {requireReason && (
          <div>
            <label className="metro-label">Reason</label>
            <input
              className="metro-input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder}
              autoFocus
            />
          </div>
        )}
        {requireTextMatch && (
          <div>
            <label className="metro-label">Type {requireTextMatch} to confirm</label>
            <input
              className="metro-input"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={requireTextMatch}
            />
          </div>
        )}
        <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="metro-btn" onClick={handleCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`metro-btn ${danger ? 'metro-btn-danger' : 'metro-btn-primary'}`}
            disabled={disabled}
            onClick={handleConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
