import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { queryKeys } from '../api/queryKeys.js';
import { AppHeader } from '../components/AppHeader.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { IconPasskey, IconPrint } from '../components/Icons.jsx';
import { runWebAuthnAuthentication, runWebAuthnRegistration } from '../lib/webauthn.js';

export function S0Login() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const returnTo = searchParams.get('returnTo') || '/';

  const { data: status, isLoading } = useQuery({
    queryKey: queryKeys.authStatus,
    queryFn: () => apiFetch('/api/auth/status'),
  });

  const [setupToken, setSetupToken] = useState('');
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [savedConfirmed, setSavedConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (status?.authenticated && recoveryCodes.length === 0) {
      navigate(returnTo, { replace: true });
    }
  }, [status, recoveryCodes.length, navigate, returnTo]);

  const finishAuth = async () => {
    window.dispatchEvent(new CustomEvent('tailor:signed-in'));
    await queryClient.invalidateQueries({ queryKey: queryKeys.authStatus });
    navigate(returnTo, { replace: true });
  };

  const handleSetup = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const options = await apiFetch('/api/auth/register/options', {
        method: 'POST',
        body: { setup_token: setupToken },
      });
      const credential = await runWebAuthnRegistration(options);
      const res = await apiFetch('/api/auth/register/verify', {
        method: 'POST',
        body: { credential, label: 'Primary passkey' },
      });
      if (res.recovery_codes?.length) {
        setRecoveryCodes(res.recovery_codes);
      } else {
        await finishAuth();
      }
    } catch (err) {
      setError(err?.detail || err?.message || 'Could not set up passkey.');
    } finally {
      setBusy(false);
    }
  };

  const handlePasskeyLogin = async () => {
    setBusy(true);
    setError('');
    try {
      const options = await apiFetch('/api/auth/login/options', { method: 'POST' });
      const credential = await runWebAuthnAuthentication(options);
      await apiFetch('/api/auth/login/verify', {
        method: 'POST',
        body: { credential },
      });
      await finishAuth();
    } catch (err) {
      setError(err?.detail || err?.message || 'Could not sign in with passkey.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecoveryLogin = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await apiFetch('/api/auth/recovery', {
        method: 'POST',
        body: { code: recoveryCode },
      });
      await finishAuth();
    } catch (err) {
      setError(err?.detail || err?.message || 'Invalid recovery code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="app-shell metro-turnstile-in">
      <AppHeader title={status?.shop_name || 'Tailor Shop'} />
      {isLoading && <MetroLoader />}

      {recoveryCodes.length > 0 ? (
        <div className="metro-surface stack-md" style={{ maxWidth: 460, margin: '24px auto' }}>
          <h2 style={{ margin: 0 }}>Save your recovery codes</h2>
          <p className="metro-helper" style={{ margin: 0 }}>
            Each code works once if you ever lose access to your passkey. Print or write them down now.
          </p>
          <div className="metro-grid-2">
            {recoveryCodes.map((c) => (
              <div key={c} className="metro-surface-alt" style={{ fontFamily: 'monospace', textAlign: 'center', fontWeight: 700 }}>
                {c}
              </div>
            ))}
          </div>
          <button type="button" className="metro-btn" onClick={() => window.print()}>
            <IconPrint /> Print codes
          </button>
          <label className="row-wrap" style={{ cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={savedConfirmed}
              onChange={(e) => setSavedConfirmed(e.target.checked)}
            />
            <span>I have saved these recovery codes</span>
          </label>
          <button
            type="button"
            className="metro-btn metro-btn-primary"
            disabled={!savedConfirmed}
            onClick={finishAuth}
          >
            Continue to shop
          </button>
        </div>
      ) : status?.setup_required ? (
        <form onSubmit={handleSetup} className="metro-surface stack-md" style={{ maxWidth: 420, margin: '24px auto' }}>
          <h2 style={{ margin: 0 }}>Set up your shop</h2>
          <p className="metro-helper" style={{ margin: 0 }}>
            Enter your setup token to register your first passkey.
          </p>
          {error && <div className="metro-banner metro-banner-danger">{error}</div>}
          <div>
            <label className="metro-label">Setup token</label>
            <input
              className="metro-input"
              type="password"
              value={setupToken}
              onChange={(e) => setSetupToken(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="metro-btn metro-btn-primary" disabled={busy}>
            <IconPasskey />
            {busy ? 'Creating passkey…' : 'Create passkey'}
          </button>
        </form>
      ) : (
        <div className="metro-surface stack-md" style={{ maxWidth: 420, margin: '24px auto' }}>
          <h2 style={{ margin: 0 }}>Sign in</h2>
          {error && <div className="metro-banner metro-banner-danger">{error}</div>}

          {!recoveryMode ? (
            <>
              <button
                type="button"
                className="metro-btn metro-btn-primary"
                disabled={busy}
                onClick={handlePasskeyLogin}
              >
                <IconPasskey />
                {busy ? 'Unlocking…' : 'Unlock with passkey'}
              </button>
              <button
                type="button"
                className="metro-btn"
                onClick={() => {
                  setError('');
                  setRecoveryMode(true);
                }}
              >
                Use a recovery code instead
              </button>
            </>
          ) : (
            <form onSubmit={handleRecoveryLogin} className="stack-md">
              <div>
                <label className="metro-label">Recovery code</label>
                <input
                  className="metro-input"
                  placeholder="XXXX-XXXX"
                  value={recoveryCode}
                  onChange={(e) => setRecoveryCode(e.target.value)}
                  autoFocus
                  required
                />
              </div>
              <button type="submit" className="metro-btn metro-btn-primary" disabled={busy}>
                {busy ? 'Checking…' : 'Sign in with code'}
              </button>
              <button
                type="button"
                className="metro-btn"
                onClick={() => {
                  setError('');
                  setRecoveryMode(false);
                }}
              >
                Back to passkey
              </button>
            </form>
          )}
        </div>
      )}
      </div>

      {recoveryCodes.length > 0 && (
        <div className="metro-print-sheet">
          <h1>{status?.shop_name || 'Tailor Shop'} — Recovery Codes</h1>
          <p>Each code works once if you lose access to your passkey. Keep this sheet safe.</p>
          <div className="metro-print-grid">
            {recoveryCodes.map((c) => (
              <div
                key={c}
                style={{
                  border: '1px solid #ccc',
                  padding: '10px 12px',
                  fontFamily: 'monospace',
                  fontSize: 16,
                  fontWeight: 700,
                }}
              >
                {c}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
