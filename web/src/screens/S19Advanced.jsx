import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { invalidatePrefixes, queryKeys } from '../api/queryKeys.js';
import { AppHeader } from '../components/AppHeader.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { IconLogout, IconSync } from '../components/Icons.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { Toast } from '../components/Toast.jsx';
import { formatDateShort } from '../lib/format.js';

export function S19Advanced() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [shopName, setShopName] = useState('');
  const [shopPhone, setShopPhone] = useState('');
  const [logoutAllOpen, setLogoutAllOpen] = useState(false);
  const [toast, setToast] = useState(null);

  const { data: settings } = useQuery({
    queryKey: queryKeys.settings,
    queryFn: () => apiFetch('/api/settings'),
  });

  const { data: syncStatus } = useQuery({
    queryKey: queryKeys.syncStatus,
    queryFn: () => apiFetch('/api/sync/status'),
  });

  const { data: dbSize } = useQuery({
    queryKey: queryKeys.dbSize,
    queryFn: () => apiFetch('/api/advanced/db-size'),
  });

  const { data: changeLog = [], isLoading: logLoading } = useQuery({
    queryKey: queryKeys.changeLog('all'),
    queryFn: () => apiFetch('/api/advanced/change-log?limit=50'),
  });

  useEffect(() => {
    if (settings) {
      setShopName(settings.name || '');
      setShopPhone(settings.phone || '');
    }
  }, [settings]);

  const saveSettingsMut = useMutation({
    mutationFn: () =>
      apiFetch('/api/settings', {
        method: 'PATCH',
        body: { name: shopName, phone: shopPhone },
      }),
    onSuccess: async () => {
      await invalidatePrefixes(queryClient, [['settings'], ['auth', 'status']]);
      setToast({ message: 'Shop contact saved.' });
    },
  });

  const syncMut = useMutation({
    mutationFn: () => apiFetch('/api/sync/run', { method: 'POST' }),
    onSuccess: async () => {
      await invalidatePrefixes(queryClient, [['sync', 'status'], ['home']]);
      setToast({ message: 'Sync completed.' });
    },
    onError: (err) => setToast({ message: err?.detail || 'Sync failed.' }),
  });

  const cleanMut = useMutation({
    mutationFn: () => apiFetch('/api/advanced/clean-cache', { method: 'POST' }),
    onSuccess: (res) => {
      const kb = Math.round((res.freed_bytes || 0) / 1024);
      setToast({
        message: `Cleaned ${res.deleted_sync_files} sync cache file(s) and ${res.deleted_old_backups} old backup(s) (${kb} KB freed).`,
      });
    },
    onError: (err) => setToast({ message: err?.detail || 'Could not clean cache.' }),
  });

  const logout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    await queryClient.invalidateQueries({ queryKey: queryKeys.authStatus });
    navigate('/login', { replace: true });
  };

  const logoutAll = async () => {
    try {
      await apiFetch('/api/auth/logout-all', { method: 'POST' });
      setLogoutAllOpen(false);
      await queryClient.invalidateQueries({ queryKey: queryKeys.authStatus });
      navigate('/login', { replace: true });
    } catch (err) {
      setLogoutAllOpen(false);
      setToast({ message: err?.detail || 'Could not sign out everywhere.' });
    }
  };

  const mb = dbSize?.bytes ? (dbSize.bytes / (1024 * 1024)).toFixed(2) : '—';

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader title="Advanced" backTo="/" showHome />

      <div className="stack-md">
        <div className="metro-surface stack-sm">
          <div className="metro-label">Shop contact</div>
          <input
            className="metro-input"
            placeholder="Shop name"
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
          />
          <input
            className="metro-input"
            placeholder="Shop phone"
            value={shopPhone}
            onChange={(e) => setShopPhone(e.target.value)}
          />
          <button
            type="button"
            className="metro-btn metro-btn-primary"
            onClick={() => saveSettingsMut.mutate()}
          >
            Save shop contact
          </button>
        </div>

        <div className="metro-surface row-between">
          <div>
            <div className="metro-label" style={{ margin: 0 }}>Sync &amp; backup</div>
            <div className="metro-helper">
              Last synced: {syncStatus?.last_synced_at ? formatDateShort(syncStatus.last_synced_at) : 'Never'}
            </div>
          </div>
          <button
            type="button"
            className="metro-btn"
            disabled={syncMut.isPending}
            onClick={() => syncMut.mutate()}
          >
            <IconSync /> {syncMut.isPending ? 'Syncing…' : 'Sync now'}
          </button>
        </div>

        <div className="metro-surface row-between">
          <span className="metro-label" style={{ margin: 0 }}>Database size</span>
          <strong>{mb} MB</strong>
        </div>

        <div className="metro-surface row-between">
          <div>
            <div className="metro-label" style={{ margin: 0 }}>Residual cache &amp; old backups</div>
            <div className="metro-helper">Clears sync cache &amp; keeps 3 newest DB backups (sketches untouched).</div>
          </div>
          <button
            type="button"
            className="metro-btn"
            disabled={cleanMut.isPending}
            onClick={() => cleanMut.mutate()}
          >
            {cleanMut.isPending ? 'Cleaning…' : 'Clean'}
          </button>
        </div>

        <div className="metro-surface stack-sm">
          <div className="metro-label">Session</div>
          <div className="row-wrap">
            <button type="button" className="metro-btn" onClick={logout}>
              <IconLogout /> Sign out
            </button>
            <button
              type="button"
              className="metro-btn metro-btn-danger"
              onClick={() => setLogoutAllOpen(true)}
            >
              Sign out everywhere
            </button>
          </div>
        </div>

        <div className="metro-surface stack-sm">
          <div className="metro-label">Recent change log</div>
          {logLoading && <MetroLoader />}
          {changeLog.map((c) => (
            <div key={c.change_id} className="metro-helper">
              {formatDateShort(c.at)} · {c.entity} #{c.entity_id} · {c.field}
            </div>
          ))}
        </div>
      </div>

      <ConfirmDialog
        open={logoutAllOpen}
        title="Sign out everywhere?"
        message="Sign out on every phone and laptop? You will need your passkey to sign back in."
        confirmLabel="Sign out everywhere"
        danger
        onConfirm={logoutAll}
        onCancel={() => setLogoutAllOpen(false)}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
