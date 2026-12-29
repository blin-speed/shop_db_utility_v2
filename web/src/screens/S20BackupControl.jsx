import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { queryKeys } from '../api/queryKeys.js';
import { AppHeader } from '../components/AppHeader.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { Toast } from '../components/Toast.jsx';
import { formatDateShort } from '../lib/format.js';

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(b / 1024))} KB`;
}

export function S20BackupControl() {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState(null);
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [toast, setToast] = useState(null);

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: queryKeys.backups,
    queryFn: () => apiFetch('/api/advanced/backups'),
  });

  const createMut = useMutation({
    mutationFn: () => apiFetch('/api/advanced/backups/create', { method: 'POST' }),
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.backups });
      setToast({ message: `Backup created: ${res.filename}` });
    },
    onError: (err) => setToast({ message: err?.detail || 'Could not create backup.' }),
  });

  const pruneMut = useMutation({
    mutationFn: () => apiFetch('/api/advanced/backups/prune', { method: 'POST' }),
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.backups });
      const kb = Math.round((res.freed_bytes || 0) / 1024);
      setToast({ message: `Pruned ${res.deleted} backup(s) older than 3 months (${kb} KB freed).` });
    },
    onError: (err) => setToast({ message: err?.detail || 'Could not prune backups.' }),
  });

  const restoreMut = useMutation({
    mutationFn: ({ filename, confirm_overwrite }) =>
      apiFetch('/api/advanced/backups/restore', {
        method: 'POST',
        body: { filename, confirm_overwrite },
      }),
    onSuccess: async (res) => {
      setConfirmTarget(null);
      setSelected(null);
      await queryClient.invalidateQueries();
      setToast({ message: `Database restored from ${res.restored}.` });
    },
    onError: (err) => {
      setConfirmTarget(null);
      setToast({ message: err?.detail || 'Could not restore backup.' });
    },
  });

  const backups = data?.backups || [];
  const hasExistingData = Boolean(data?.has_existing_data);

  const handleRestoreClick = (backup) => {
    if (hasExistingData) {
      setConfirmTarget(backup);
    } else {
      restoreMut.mutate({ filename: backup.filename, confirm_overwrite: true });
    }
  };

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader title="Backup Control" backTo="/advanced" showHome />

      <div className="stack-md">
        <div className="metro-surface stack-sm">
          <div className="metro-label">Backup location &amp; schedule</div>
          <div className="metro-helper" style={{ wordBreak: 'break-all' }}>
            Folder: <strong>{data?.backup_dir || '—'}</strong>
          </div>
          <div className="metro-helper">
            Auto-sync runs at <strong>1:00 PM</strong> and <strong>9:00 PM IST</strong>. DB backups run monthly and on demand; backups older than 3 months are automatically removed (newest always kept).
          </div>
          <div className="row-wrap">
            <button
              type="button"
              className="metro-btn metro-btn-primary"
              disabled={createMut.isPending}
              onClick={() => createMut.mutate()}
            >
              {createMut.isPending ? 'Creating…' : 'Create backup now'}
            </button>
            <button
              type="button"
              className="metro-btn"
              disabled={pruneMut.isPending}
              onClick={() => pruneMut.mutate()}
            >
              {pruneMut.isPending ? 'Pruning…' : 'Prune >3 months old'}
            </button>
            <button
              type="button"
              className="metro-btn"
              disabled={isFetching}
              onClick={() => refetch()}
            >
              {isFetching ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>

        <div className="metro-surface stack-sm">
          <div className="metro-label">Available backups ({backups.length})</div>
          {isLoading && <MetroLoader />}
          {!isLoading && backups.length === 0 && (
            <div className="metro-helper">No backups found yet. Tap &ldquo;Create backup now&rdquo; to make one.</div>
          )}

          {backups.map((b) => {
            const isSelected = selected?.filename === b.filename;
            return (
              <div
                key={b.filename}
                className="stack-sm"
                style={{
                  padding: '10px',
                  border: isSelected ? '2px solid var(--tile-primary)' : '1px solid rgba(255,255,255,0.14)',
                  cursor: 'pointer',
                }}
                onClick={() => setSelected(isSelected ? null : b)}
              >
                <div className="row-between">
                  <strong style={{ wordBreak: 'break-all' }}>{b.filename}</strong>
                  <span>{formatBytes(b.size_bytes)}</span>
                </div>
                <div className="row-between metro-helper">
                  <span>{formatDateShort(b.created_at)}</span>
                  <span>{b.encrypted ? 'Encrypted (.age)' : 'Restorable (.dump)'}</span>
                </div>
                {isSelected && (
                  <div className="row-wrap" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="metro-btn metro-btn-danger"
                      disabled={b.encrypted || restoreMut.isPending}
                      onClick={() => handleRestoreClick(b)}
                    >
                      {restoreMut.isPending ? 'Restoring…' : 'Restore this backup'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title="Overwrite current database?"
        message={
          confirmTarget
            ? `Are you sure you want to overwrite the current database with ${confirmTarget.filename} (${formatDateShort(confirmTarget.created_at)})? Any orders or payments added after that backup will be replaced.`
            : ''
        }
        confirmLabel="Yes, overwrite & restore"
        danger
        onConfirm={() =>
          confirmTarget &&
          restoreMut.mutate({ filename: confirmTarget.filename, confirm_overwrite: true })
        }
        onCancel={() => setConfirmTarget(null)}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
