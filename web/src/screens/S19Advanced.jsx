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
import { formatDateShort, formatINR } from '../lib/format.js';

export function S19Advanced() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('general');
  const [shopName, setShopName] = useState('');
  const [shopPhone, setShopPhone] = useState('');
  const [logoutAllOpen, setLogoutAllOpen] = useState(false);
  const [purgeNeonOpen, setPurgeNeonOpen] = useState(false);
  const [tokenQuery, setTokenQuery] = useState('');
  const [tokenFilter, setTokenFilter] = useState('all');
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

  const {
    data: neonStatus,
    isLoading: neonLoading,
    isFetching: neonFetching,
    error: neonError,
    refetch: refetchNeon,
  } = useQuery({
    queryKey: queryKeys.neonStatus,
    queryFn: () => apiFetch('/api/advanced/neon-status'),
    enabled: tab === 'monitoring',
    retry: false,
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
      await invalidatePrefixes(queryClient, [['sync', 'status'], ['home'], ['advanced', 'neonStatus']]);
      setToast({ message: 'Sync completed.' });
    },
    onError: (err) => setToast({ message: err?.detail || 'Sync failed.' }),
  });

  const neonActionMut = useMutation({
    mutationFn: (payload) =>
      apiFetch('/api/advanced/neon-action', {
        method: 'POST',
        body: payload,
      }),
    onSuccess: async (res, vars) => {
      setPurgeNeonOpen(false);
      await invalidatePrefixes(queryClient, [['advanced', 'neonStatus']]);
      if (vars.action === 'prune_empty') {
        setToast({ message: `Pruned ${res.deleted ?? 0} inactive client(s) from Neon.` });
      } else if (vars.action === 'purge_all') {
        setToast({ message: `Purged ${res.deleted ?? 0} row(s) from Neon (local DB untouched).` });
      } else if (vars.action === 'vacuum') {
        setToast({ message: 'Neon VACUUM completed.' });
      } else if (vars.action === 'revoke_client') {
        setToast({ message: 'Removed client token from Neon (local record untouched).' });
      }
    },
    onError: (err) => {
      setPurgeNeonOpen(false);
      setToast({ message: err?.detail || 'Neon action failed.' });
    },
  });

  const neonSettingsMut = useMutation({
    mutationFn: (smart_sync) =>
      apiFetch('/api/advanced/neon-settings', {
        method: 'PATCH',
        body: { smart_sync },
      }),
    onSuccess: async (res) => {
      await invalidatePrefixes(queryClient, [['advanced', 'neonStatus']]);
      setToast({
        message: res.smart_sync
          ? 'Smart Sync enabled (0-order clients skipped on sync).'
          : 'Smart Sync disabled (all clients synced).',
      });
    },
    onError: (err) => setToast({ message: err?.detail || 'Could not save sync preference.' }),
  });

  const rotateTokenMut = useMutation({
    mutationFn: (clientId) => apiFetch(`/api/clients/${clientId}/rotate-token`, { method: 'POST' }),
    onSuccess: async () => {
      await invalidatePrefixes(queryClient, [['advanced', 'neonStatus'], ['clients']]);
      setToast({ message: 'Patron token rotated & old link removed from Neon. Sync to push new link.' });
    },
    onError: (err) => setToast({ message: err?.detail || 'Could not rotate token.' }),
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

  const neonClients = neonStatus?.clients || [];
  const filteredNeonClients = neonClients.filter((c) => {
    if (tokenFilter === 'active' && c.order_count === 0) return false;
    if (tokenFilter === 'inactive' && c.order_count > 0) return false;
    const q = tokenQuery.trim().toLowerCase();
    if (q && !(c.client_name || '').toLowerCase().includes(q) && !String(c.token || '').toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });
  const neonUsedMb = neonStatus?.db_bytes ? (neonStatus.db_bytes / (1024 * 1024)).toFixed(2) : '0.00';
  const neonTableKb = neonStatus?.table_bytes ? Math.round(neonStatus.table_bytes / 1024) : 0;
  const neonQuotaMb = neonStatus?.quota_bytes ? Math.round(neonStatus.quota_bytes / (1024 * 1024)) : 1024;
  const neonPct = neonStatus?.quota_bytes
    ? Math.min(100, Math.max(0, (neonStatus.db_bytes / neonStatus.quota_bytes) * 100))
    : 0;
  const patronBase = neonStatus?.patron_base_url || window.location.origin;

  const copyPatronLink = async (token) => {
    const url = `${patronBase}/p/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      setToast({ message: 'Patron link copied.' });
    } catch {
      setToast({ message: url });
    }
  };

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader title="Advanced" backTo="/" showHome />

      <div className="row-wrap" style={{ marginBottom: 12 }}>
        <button
          type="button"
          className={`metro-btn ${tab === 'general' ? 'metro-btn-primary' : ''}`}
          onClick={() => setTab('general')}
        >
          General
        </button>
        <button
          type="button"
          className={`metro-btn ${tab === 'monitoring' ? 'metro-btn-primary' : ''}`}
          onClick={() => setTab('monitoring')}
        >
          Monitoring
        </button>
      </div>

      {tab === 'general' && (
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
          <div>
            <div className="metro-label" style={{ margin: 0 }}>Backup control</div>
            <div className="metro-helper">View Download backups, create on-demand dumps, or restore.</div>
          </div>
          <button
            type="button"
            className="metro-btn metro-btn-primary"
            onClick={() => navigate('/advanced/backups')}
          >
            Backup control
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
      )}

      {tab === 'monitoring' && (
        <div className="stack-md">
          <div className="metro-surface stack-sm">
            <div className="metro-helper" style={{ margin: 0 }}>
              Controls the cloud Neon mirror only — local shop records stay untouched.
            </div>
          </div>

          {neonLoading && <MetroLoader />}

          {neonError && (
            <div className="metro-surface stack-sm">
              <div className="metro-label" style={{ color: '#c62828' }}>Could not reach Neon mirror</div>
              <div className="metro-helper">{neonError.detail || 'Check internet connection or PATRON_SYNC_URL.'}</div>
              <button type="button" className="metro-btn" onClick={() => refetchNeon()}>
                Retry
              </button>
            </div>
          )}

          {neonStatus && !neonStatus.configured && (
            <div className="metro-surface stack-sm">
              <div className="metro-label">Neon mirror not configured</div>
              <div className="metro-helper">Set PATRON_SYNC_URL in api/.env to monitor and manage cloud patron links.</div>
            </div>
          )}

          {neonStatus?.configured && (
            <>
              <div className="metro-surface stack-sm">
                <div className="row-between">
                  <div>
                    <div className="metro-label" style={{ margin: 0 }}>Neon storage</div>
                    <div className="metro-helper">
                      {neonUsedMb} MB / {neonQuotaMb} MB ({neonPct.toFixed(1)}%) · table {neonTableKb} KB
                    </div>
                  </div>
                  <div className="row-wrap">
                    <button
                      type="button"
                      className="metro-btn"
                      disabled={neonFetching}
                      onClick={() => refetchNeon()}
                    >
                      {neonFetching ? 'Refreshing…' : 'Refresh'}
                    </button>
                    <button
                      type="button"
                      className="metro-btn metro-btn-primary"
                      disabled={syncMut.isPending}
                      onClick={() => syncMut.mutate()}
                    >
                      <IconSync /> {syncMut.isPending ? 'Syncing…' : 'Sync now'}
                    </button>
                  </div>
                </div>
                <div style={{ height: 8, background: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
                  <div
                    style={{
                      height: '100%',
                      width: `${Math.max(neonPct, neonStatus.token_count > 0 ? 2 : 0)}%`,
                      background: neonPct > 80 ? '#d9534f' : '#1ba1e2',
                    }}
                  />
                </div>
                <div className="row-between metro-helper">
                  <span>Live tokens: <strong>{neonStatus.token_count}</strong></span>
                  <span>Mirrored active orders: <strong>{neonStatus.total_orders}</strong></span>
                </div>
              </div>

              <div className="metro-surface stack-sm">
                <div className="metro-label">Smart Sync &amp; maintenance</div>
                <label className="row-between" style={{ cursor: 'pointer', gap: 12 }}>
                  <div>
                    <div>Only sync clients with active or unpaid orders</div>
                    <div className="metro-helper">
                      Skips 0-order clients on Neon. If they place a new order later, the next sync pushes them back automatically.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(neonStatus.smart_sync)}
                    disabled={neonSettingsMut.isPending}
                    onChange={(e) => neonSettingsMut.mutate(e.target.checked)}
                    style={{ width: 20, height: 20, flexShrink: 0 }}
                  />
                </label>

                <div className="row-wrap">
                  <button
                    type="button"
                    className="metro-btn"
                    disabled={neonActionMut.isPending}
                    onClick={() => neonActionMut.mutate({ action: 'prune_empty' })}
                  >
                    Prune inactive (0 orders)
                  </button>
                  <button
                    type="button"
                    className="metro-btn"
                    disabled={neonActionMut.isPending}
                    onClick={() => neonActionMut.mutate({ action: 'vacuum' })}
                  >
                    Reclaim space (VACUUM)
                  </button>
                  <button
                    type="button"
                    className="metro-btn metro-btn-danger"
                    disabled={neonActionMut.isPending}
                    onClick={() => setPurgeNeonOpen(true)}
                  >
                    Purge Neon mirror
                  </button>
                </div>
              </div>

              <div className="metro-surface stack-sm">
                <div className="row-between">
                  <div className="metro-label" style={{ margin: 0 }}>
                    Live tokens on Neon ({filteredNeonClients.length})
                  </div>
                </div>
                <input
                  className="metro-input"
                  placeholder="Search client name or token…"
                  value={tokenQuery}
                  onChange={(e) => setTokenQuery(e.target.value)}
                />
                <div className="row-wrap">
                  {[
                    ['all', 'All'],
                    ['active', 'Active orders'],
                    ['inactive', 'Inactive (0)'],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`metro-btn ${tokenFilter === key ? 'metro-btn-primary' : ''}`}
                      onClick={() => setTokenFilter(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {filteredNeonClients.length === 0 && (
                  <div className="metro-helper">No matching tokens on Neon.</div>
                )}

                {filteredNeonClients.map((c) => (
                  <div
                    key={c.token}
                    className="stack-sm"
                    style={{ paddingTop: 8, borderTop: '1px solid rgba(255,255,255,0.12)' }}
                  >
                    <div className="row-between">
                      <strong>{c.client_name}</strong>
                      <span className="metro-helper">
                        {c.order_count} active · {c.total_due > 0 ? `Due ${formatINR(c.total_due)}` : 'No due'}
                      </span>
                    </div>
                    <div className="row-between metro-helper">
                      <span>Token …{String(c.token).slice(-8)} · {(c.payload_bytes / 1024).toFixed(1)} KB</span>
                      <span>Synced {c.updated_at ? formatDateShort(c.updated_at) : '—'}</span>
                    </div>
                    <div className="row-wrap">
                      <button type="button" className="metro-btn" onClick={() => copyPatronLink(c.token)}>
                        Copy link
                      </button>
                      <button
                        type="button"
                        className="metro-btn"
                        disabled={neonActionMut.isPending}
                        onClick={() => neonActionMut.mutate({ action: 'revoke_client', client_id: c.client_id })}
                      >
                        Remove from Neon
                      </button>
                      <button
                        type="button"
                        className="metro-btn"
                        disabled={rotateTokenMut.isPending}
                        onClick={() => rotateTokenMut.mutate(c.client_id)}
                      >
                        Rotate token
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      <ConfirmDialog
        open={purgeNeonOpen}
        title="Purge Neon mirror?"
        message="This clears all patron mirror rows from Neon only. Your local shop database stays completely untouched, and the next Sync will re-push active clients."
        confirmLabel="Purge Neon"
        danger
        onConfirm={() => neonActionMut.mutate({ action: 'purge_all' })}
        onCancel={() => setPurgeNeonOpen(false)}
      />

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
