import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { invalidatePrefixes, queryKeys } from '../api/queryKeys.js';
import { AppHeader } from '../components/AppHeader.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { IconPlus } from '../components/Icons.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { Toast } from '../components/Toast.jsx';
import { formatDateShort, formatINR } from '../lib/format.js';

export function S15Payments() {
  const queryClient = useQueryClient();
  const [clientId, setClientId] = useState('');
  const [method, setMethod] = useState('');
  const [includeDeleted, setIncludeDeleted] = useState(true);

  const [recordOpen, setRecordOpen] = useState(false);
  const [recClientId, setRecClientId] = useState('');
  const [recAmount, setRecAmount] = useState('');
  const [recMethod, setRecMethod] = useState('Cash');
  const [recNotes, setRecNotes] = useState('');

  const [refundTarget, setRefundTarget] = useState(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundMethod, setRefundMethod] = useState('Cash');

  const [revokeTarget, setRevokeTarget] = useState(null);
  const [revokePreview, setRevokePreview] = useState(null);
  const [revokeBlocked, setRevokeBlocked] = useState('');
  const [reenterAfterRevoke, setReenterAfterRevoke] = useState(false);

  const [toast, setToast] = useState(null);

  const { data: clients = [] } = useQuery({
    queryKey: queryKeys.clients(''),
    queryFn: () => apiFetch('/api/clients'),
  });

  const { data: payments = [], isLoading } = useQuery({
    queryKey: queryKeys.payments({ clientId, method, includeDeleted }),
    queryFn: () => {
      const qs = new URLSearchParams({ include_deleted: String(includeDeleted) });
      if (clientId) qs.set('client_id', clientId);
      if (method) qs.set('method', method);
      return apiFetch(`/api/payments?${qs.toString()}`);
    },
  });

  const invalidateMoney = () =>
    invalidatePrefixes(queryClient, [
      ['home'],
      ['orders'],
      ['order'],
      ['delivery'],
      ['clients'],
      ['client'],
      ['payments'],
      ['stats'],
    ]);

  const recordMut = useMutation({
    mutationFn: () =>
      apiFetch('/api/payments', {
        method: 'POST',
        body: {
          client_id: Number(recClientId),
          amount: Number(recAmount),
          method: recMethod,
          notes: recNotes || null,
          request_id: crypto.randomUUID(),
        },
      }),
    onSuccess: async () => {
      setRecordOpen(false);
      setRecAmount('');
      setRecNotes('');
      await invalidateMoney();
      setToast({ message: 'Payment recorded.' });
    },
    onError: (err) => setToast({ message: err?.detail || 'Could not record payment.' }),
  });

  const refundMut = useMutation({
    mutationFn: () =>
      apiFetch('/api/payments/refund', {
        method: 'POST',
        body: {
          client_id: refundTarget.client_id,
          order_id: refundTarget.order_id,
          refund_of_payment_id: refundTarget.payment_id,
          amount: Number(refundAmount),
          method: refundMethod,
          request_id: crypto.randomUUID(),
        },
      }),
    onSuccess: async () => {
      setRefundTarget(null);
      setRefundAmount('');
      await invalidateMoney();
      setToast({ message: 'Refund recorded.' });
    },
    onError: (err) => setToast({ message: err?.detail || 'Could not record refund.' }),
  });

  const revokeMut = useMutation({
    mutationFn: ({ paymentId, reason }) =>
      apiFetch(`/api/payments/${paymentId}/revoke`, {
        method: 'POST',
        body: { reason },
      }),
    onSuccess: async () => {
      const target = revokeTarget;
      const reenter = reenterAfterRevoke;
      setRevokeTarget(null);
      setRevokePreview(null);
      setRevokeBlocked('');
      setReenterAfterRevoke(false);
      await invalidateMoney();
      setToast({ message: 'Payment revoked.' });
      if (reenter && target) {
        setRecClientId(String(target.client_id));
        setRecAmount(String(Math.abs(target.amount)));
        setRecMethod(target.method);
        setRecordOpen(true);
      }
    },
    onError: (err) => {
      setToast({ message: err?.detail || 'Could not revoke payment.' });
    },
  });

  const openRevoke = async (p, reenter = false) => {
    setRevokeTarget(p);
    setRevokePreview(null);
    setRevokeBlocked('');
    setReenterAfterRevoke(reenter);
    try {
      const prev = await apiFetch(`/api/payments/${p.payment_id}/revoke-preview`, {
        method: 'POST',
      });
      setRevokePreview(prev);
    } catch (err) {
      setRevokeBlocked(err?.detail || 'Cannot revoke this payment.');
    }
  };

  // Group child refunds under parent payments
  const refundsByParent = {};
  const topRows = [];
  for (const p of payments) {
    if (p.refund_of_payment_id) {
      if (!refundsByParent[p.refund_of_payment_id]) refundsByParent[p.refund_of_payment_id] = [];
      refundsByParent[p.refund_of_payment_id].push(p);
    } else {
      topRows.push(p);
    }
  }

  const renderRow = (p, indented = false) => {
    const isRevoked = Boolean(p.deleted_at);
    return (
      <div
        key={p.payment_id}
        className="metro-surface stack-sm"
        style={{
          marginLeft: indented ? 24 : 0,
          opacity: isRevoked ? 0.65 : 1,
        }}
      >
        <div className="row-between">
          <div style={{ textDecoration: isRevoked ? 'line-through' : 'none' }}>
            <strong>{p.client_name}</strong> · {p.type} ({p.method})
            <div className="metro-helper">
              {formatDateShort(p.date)}
              {p.order_code ? ` · Order ${p.order_code}` : p.order_id ? ` · Order #${p.order_id}` : ''}
              {p.notes ? ` · ${p.notes}` : ''}
            </div>
          </div>
          <strong style={{ textDecoration: isRevoked ? 'line-through' : 'none' }}>
            {formatINR(p.amount)}
          </strong>
        </div>

        {isRevoked ? (
          <div className="metro-helper">
            Revoked {formatDateShort(p.deleted_at)}: {p.deleted_reason}
          </div>
        ) : (
          <div className="row-wrap">
            {p.type !== 'Refund' && (
              <button
                type="button"
                className="metro-btn"
                onClick={() => {
                  setRefundTarget(p);
                  setRefundAmount(String(p.amount));
                  setRefundMethod(p.method);
                }}
              >
                Refund
              </button>
            )}
            <button type="button" className="metro-btn" onClick={() => openRevoke(p, false)}>
              Revoke
            </button>
            {p.type !== 'Refund' && (
              <button type="button" className="metro-btn" onClick={() => openRevoke(p, true)}>
                Revoke &amp; Re-enter
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader
        title="Payments"
        backTo="/"
        showHome
        rightExtra={
          <button
            type="button"
            className="metro-btn metro-btn-primary"
            onClick={() => setRecordOpen(true)}
          >
            <IconPlus /> Record
          </button>
        }
      />

      <div className="stack-md">
        <div className="metro-grid-2">
          <select className="metro-select" value={clientId} onChange={(e) => setClientId(e.target.value)}>
            <option value="">All customers</option>
            {clients.map((c) => (
              <option key={c.client_id} value={c.client_id}>{c.client_name}</option>
            ))}
          </select>
          <select className="metro-select" value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="">All methods</option>
            <option value="Cash">Cash</option>
            <option value="UPI">UPI</option>
            <option value="Card">Card</option>
            <option value="Bank Transfer">Bank Transfer</option>
            <option value="Other">Other</option>
          </select>
        </div>

        <label className="row-wrap" style={{ cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={includeDeleted}
            onChange={(e) => setIncludeDeleted(e.target.checked)}
          />
          <span>Show deleted</span>
        </label>

        {isLoading && <MetroLoader />}

        <div className="stack-sm">
          {topRows.map((p) => (
            <div key={p.payment_id} className="stack-sm">
              {renderRow(p, false)}
              {(refundsByParent[p.payment_id] || []).map((child) => renderRow(child, true))}
            </div>
          ))}
        </div>
      </div>

      {/* Record payment modal */}
      <ConfirmDialog
        open={recordOpen}
        title="Record payment"
        confirmLabel="Save payment"
        confirmDisabled={!recClientId || Number(recAmount) <= 0}
        onConfirm={() => recordMut.mutate()}
        onCancel={() => setRecordOpen(false)}
      >
        <div className="stack-sm">
          <select className="metro-select" value={recClientId} onChange={(e) => setRecClientId(e.target.value)}>
            <option value="">Select customer…</option>
            {clients.map((c) => (
              <option key={c.client_id} value={c.client_id}>{c.client_name}</option>
            ))}
          </select>
          <input
            className="metro-input"
            type="number"
            min="1"
            step="any"
            inputMode="decimal"
            placeholder="Amount (₹)"
            value={recAmount}
            onChange={(e) => setRecAmount(e.target.value)}
          />
          <select className="metro-select" value={recMethod} onChange={(e) => setRecMethod(e.target.value)}>
            <option value="Cash">Cash</option>
            <option value="UPI">UPI</option>
            <option value="Card">Card</option>
            <option value="Bank Transfer">Bank Transfer</option>
            <option value="Other">Other</option>
          </select>
          <input
            className="metro-input"
            placeholder="Notes (optional)"
            value={recNotes}
            onChange={(e) => setRecNotes(e.target.value)}
          />
        </div>
      </ConfirmDialog>

      {/* Refund modal */}
      <ConfirmDialog
        open={Boolean(refundTarget)}
        title="Record refund"
        confirmLabel="Save refund"
        confirmDisabled={Number(refundAmount) <= 0}
        onConfirm={() => refundMut.mutate()}
        onCancel={() => setRefundTarget(null)}
      >
        <div className="stack-sm">
          <input
            className="metro-input"
            type="number"
            min="1"
            step="any"
            inputMode="decimal"
            value={refundAmount}
            onChange={(e) => setRefundAmount(e.target.value)}
          />
          <select className="metro-select" value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)}>
            <option value="Cash">Cash</option>
            <option value="UPI">UPI</option>
            <option value="Card">Card</option>
            <option value="Bank Transfer">Bank Transfer</option>
            <option value="Other">Other</option>
          </select>
        </div>
      </ConfirmDialog>

      {/* Revoke modal */}
      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Revoke this payment?"
        confirmLabel="Revoke"
        danger
        requireReason={!revokeBlocked}
        reasonPlaceholder="e.g. Entered under the wrong customer"
        confirmDisabled={Boolean(revokeBlocked)}
        onConfirm={(reason) => revokeMut.mutate({ paymentId: revokeTarget.payment_id, reason })}
        onCancel={() => {
          setRevokeTarget(null);
          setRevokePreview(null);
          setRevokeBlocked('');
        }}
      >
        {revokeBlocked ? (
          <div className="metro-banner metro-banner-danger">{revokeBlocked}</div>
        ) : revokePreview ? (
          <div className="metro-surface-alt stack-sm">
            <div className="metro-helper">
              Customer due: {formatINR(revokePreview.before.total_due)} →{' '}
              <strong>{formatINR(revokePreview.after.total_due)}</strong>
            </div>
          </div>
        ) : (
          <MetroLoader />
        )}
      </ConfirmDialog>

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
