import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { invalidatePrefixes, queryKeys } from '../api/queryKeys.js';
import { AppHeader } from '../components/AppHeader.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { IconCheck, IconShare, IconWhatsApp } from '../components/Icons.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { StatusChip } from '../components/StatusChip.jsx';
import { Toast } from '../components/Toast.jsx';
import { formatDateShort, formatDueLabel, formatINR, formatSubtotal } from '../lib/format.js';
import { buildWhatsAppUrl, sharePatronLink } from '../lib/share.js';

export function S11OrderDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [refundChoice, setRefundChoice] = useState('credit');
  const [refundMethod, setRefundMethod] = useState('Cash');
  const [toast, setToast] = useState(null);

  const { data: auth } = useQuery({
    queryKey: queryKeys.authStatus,
    queryFn: () => apiFetch('/api/auth/status'),
  });
  const patronBaseUrl = auth?.patron_base_url || '';

  const { data: order, isLoading, error } = useQuery({
    queryKey: queryKeys.order(id),
    queryFn: () => apiFetch(`/api/orders/${id}`),
  });

  const bulkStatusMut = useMutation({
    mutationFn: ({ garment_ids, status }) =>
      apiFetch('/api/garments/status', {
        method: 'POST',
        body: { garment_ids, status },
      }),
    onSuccess: async () => {
      setSelectMode(false);
      setSelectedIds([]);
      await invalidatePrefixes(queryClient, [
        ['home'],
        ['orders'],
        ['order'],
        ['garment'],
        ['delivery'],
        ['stats'],
      ]);
      setToast({ message: 'Garments updated.' });
    },
    onError: (err) => setToast({ message: err?.detail || 'Could not update garments.' }),
  });

  const cancelMut = useMutation({
    mutationFn: (note) => {
      const body = { note };
      if (order?.advance > 0 && refundChoice === 'refund') {
        body.refund = {
          amount: order.advance,
          method: refundMethod,
          request_id: crypto.randomUUID(),
        };
      }
      return apiFetch(`/api/orders/${id}/cancel`, { method: 'POST', body });
    },
    onSuccess: async () => {
      setCancelOpen(false);
      await invalidatePrefixes(queryClient, [
        ['home'],
        ['orders'],
        ['order'],
        ['clients'],
        ['client', order?.client_id],
        ['delivery'],
        ['payments'],
        ['stats'],
      ]);
      setToast({ message: 'Order cancelled.' });
    },
    onError: (err) => {
      setCancelOpen(false);
      setToast({ message: err?.detail || 'Cannot cancel this order.' });
    },
  });

  if (isLoading) {
    return (
      <div className="app-shell">
        <AppHeader title={`Order #${id}`} backTo="/orders" showHome />
        <MetroLoader />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="app-shell">
        <AppHeader title={`Order #${id}`} backTo="/orders" showHome />
        <div className="metro-surface">Could not find that order.</div>
      </div>
    );
  }

  const toggleSelect = (gid) => {
    setSelectedIds((prev) =>
      prev.includes(gid) ? prev.filter((x) => x !== gid) : [...prev, gid],
    );
  };

  const overflowItems =
    order.status === 'Active'
      ? [{ label: 'Cancel order', onClick: () => setCancelOpen(true) }]
      : [];

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader
        title={`${order.client_name} · ${order.order_code || `#${order.order_id}`}`}
        backTo="/orders"
        showHome
        overflowItems={overflowItems}
      />

      <div className="stack-md">
        <div className="metro-surface stack-sm">
          <div className="row-between">
            <StatusChip status={order.status} />
            <span className="metro-helper">{formatDateShort(order.order_date)}</span>
          </div>
          <div className="metro-grid-2">
            <div>
              <div className="metro-label">Total</div>
              <strong>{formatSubtotal(order.priced_subtotal, order.price_pending)}</strong>
            </div>
            <div>
              <div className="metro-label">Paid / Due</div>
              <strong>
                {formatINR(order.paid)} / {order.due != null ? formatINR(order.due) : 'Pending'}
              </strong>
            </div>
          </div>
          {order.notes && <p className="metro-helper" style={{ margin: 0 }}>{order.notes}</p>}
        </div>

        {order.status === 'Cancelled' && (
          <div className="metro-surface" style={{ borderLeft: '4px solid var(--tile-overdue)' }}>
            <strong>Order already cancelled</strong>
            <div className="metro-helper">
              This order has been cancelled and cannot be edited or cancelled again.
            </div>
          </div>
        )}

        <div className="row-between" style={{ flexWrap: 'wrap' }}>
          <div className="row-wrap">
            <button
              type="button"
              className="metro-btn"
              onClick={async () => {
                const res = await sharePatronLink({
                  token: order.client_public_token,
                  clientName: order.client_name,
                  orderId: order.order_code || order.order_id,
                  baseUrl: patronBaseUrl,
                });
                setToast({ message: res === 'copied' ? 'Customer link copied.' : 'Share sheet opened.' });
              }}
            >
              <IconShare /> Share link
            </button>
            <a
              className="metro-btn metro-btn-success"
              href={buildWhatsAppUrl({
                phone: order.client_phone_no,
                token: order.client_public_token,
                clientName: order.client_name,
                orderId: order.order_code || order.order_id,
                baseUrl: patronBaseUrl,
              })}
              target="_blank"
              rel="noopener noreferrer"
            >
              <IconWhatsApp /> WhatsApp
            </a>
            {order.status !== 'Cancelled' && (
              <button
                type="button"
                className="metro-btn metro-btn-primary"
                onClick={() => navigate(`/deliver/${order.client_id}`)}
              >
                Go to delivery
              </button>
            )}
          </div>

          {order.status !== 'Cancelled' && (
            <button
              type="button"
              className={`metro-btn ${selectMode ? 'metro-btn-primary' : ''}`}
              onClick={() => {
                setSelectMode((v) => !v);
                setSelectedIds([]);
              }}
            >
              <IconCheck /> {selectMode ? 'Done' : 'Select'}
            </button>
          )}
        </div>

        {selectMode && selectedIds.length > 0 && (
          <div className="metro-surface-alt row-wrap">
            <span className="metro-helper">{selectedIds.length} selected:</span>
            {['Cutting', 'Stitching', 'Trial', 'Ready'].map((st) => (
              <button
                key={st}
                type="button"
                className="metro-btn metro-btn-primary"
                onClick={() => bulkStatusMut.mutate({ garment_ids: selectedIds, status: st })}
              >
                {st}
              </button>
            ))}
          </div>
        )}

        <div className="stack-sm">
          {order.garments.map((g) => {
            const isSelected = selectedIds.includes(g.garment_id);
            return (
              <button
                key={g.garment_id}
                type="button"
                className="metro-surface row-between"
                style={{
                  width: '100%',
                  textAlign: 'left',
                  cursor: 'pointer',
                  borderColor: isSelected ? 'var(--tile-primary)' : undefined,
                }}
                onClick={() => {
                  if (selectMode) toggleSelect(g.garment_id);
                  else navigate(`/garments/${g.garment_id}`);
                }}
              >
                <div className="row-wrap">
                  {selectMode && (
                    <input
                      type="checkbox"
                      checked={isSelected}
                      readOnly
                      style={{ width: 18, height: 18 }}
                    />
                  )}
                  <div>
                    <strong>{g.garment_type_name}</strong> ({g.work_type})
                    <div className="metro-helper">
                      {g.details || 'No details'} · {formatDueLabel(g.due_date)}
                    </div>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <StatusChip status={g.status} />
                  <div className="metro-helper" style={{ marginTop: 4 }}>
                    {formatINR(g.garment_cost)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <ConfirmDialog
        open={cancelOpen}
        title="Cancel this order?"
        message={
          order.advance > 0
            ? `This order has ${formatINR(order.advance)} in advance. Keep it as customer credit, or record a refund?`
            : 'All non-delivered garments in this order will be cancelled.'
        }
        confirmLabel="Cancel order"
        danger
        onConfirm={() => cancelMut.mutate('Order cancelled')}
        onCancel={() => setCancelOpen(false)}
      >
        {order.advance > 0 && (
          <div className="stack-sm">
            <label className="row-wrap">
              <input
                type="radio"
                name="refundChoice"
                checked={refundChoice === 'credit'}
                onChange={() => setRefundChoice('credit')}
              />
              <span>Keep {formatINR(order.advance)} as customer credit</span>
            </label>
            <label className="row-wrap">
              <input
                type="radio"
                name="refundChoice"
                checked={refundChoice === 'refund'}
                onChange={() => setRefundChoice('refund')}
              />
              <span>Record {formatINR(order.advance)} refund now</span>
            </label>
            {refundChoice === 'refund' && (
              <select
                className="metro-select"
                value={refundMethod}
                onChange={(e) => setRefundMethod(e.target.value)}
              >
                <option value="Cash">Cash</option>
                <option value="UPI">UPI</option>
                <option value="Card">Card</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Other">Other</option>
              </select>
            )}
          </div>
        )}
      </ConfirmDialog>

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
