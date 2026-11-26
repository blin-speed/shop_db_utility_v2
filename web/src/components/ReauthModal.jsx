import { useEffect, useRef, useState } from 'react';
import { apiFetch, registerReauthHandler } from '../api/client.js';
import { runWebAuthnAuthentication } from '../lib/webauthn.js';
import { IconPasskey } from './Icons.jsx';

export function ReauthModal() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const resolverRef = useRef(null);

  useEffect(() => {
    return registerReauthHandler(() => {
      return new Promise((resolve) => {
        resolverRef.current = resolve;
        setError('');
        setOpen(true);
      });
    });
  }, []);

  const close = (result) => {
    setOpen(false);
    setBusy(false);
    setError('');
    const res = resolverRef.current;
    resolverRef.current = null;
    if (res) res(result);
  };

  const handleUnlock = async () => {
    setBusy(true);
    setError('');
    try {
      const options = await apiFetch('/api/auth/reauth/options', { method: 'POST' });
      const credential = await runWebAuthnAuthentication(options);
      await apiFetch('/api/auth/reauth/verify', {
        method: 'POST',
        body: { credential },
      });
      close(true);
    } catch (err) {
      setBusy(false);
      setError(err?.detail || err?.message || 'Could not unlock with passkey.');
    }
  };

  if (!open) return null;

  return (
    <div className="metro-backdrop" role="dialog" aria-modal="true">
      <div className="metro-dialog stack-md">
        <h2 style={{ margin: 0, fontSize: 18 }}>Confirm it is you</h2>
        <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>
          Unlock with your passkey to continue this sensitive action.
        </p>
        {error && <div className="metro-banner metro-banner-danger">{error}</div>}
        <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="metro-btn" disabled={busy} onClick={() => close(false)}>
            Cancel
          </button>
          <button
            type="button"
            className="metro-btn metro-btn-primary"
            disabled={busy}
            onClick={handleUnlock}
          >
            <IconPasskey />
            {busy ? 'Unlocking…' : 'Unlock with passkey'}
          </button>
        </div>
      </div>
    </div>
  );
}
