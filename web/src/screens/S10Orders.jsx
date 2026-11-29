import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { queryKeys } from '../api/queryKeys.js';
import { AppHeader } from '../components/AppHeader.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { StatusChip } from '../components/StatusChip.jsx';
import { formatDueLabel, formatINR, formatSubtotal } from '../lib/format.js';

const FILTERS = [
  { key: 'today', label: 'Due today', hint: 'Orders with garments due today or overdue.' },
  { key: 'week', label: 'This week (Sun–Sat)', hint: 'Orders due by this Saturday.' },
  { key: 'ready', label: 'Ready for pickup', hint: 'Orders with garments in Trial or Ready.' },
  { key: 'all', label: 'Active', hint: 'All active orders currently in the workshop.' },
  { key: 'completed', label: 'Completed', hint: 'Delivered orders.' },
  { key: 'cancelled', label: 'Cancelled', hint: 'Cancelled orders (advances kept as credit or refunded).' },
];

export function S10Orders() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialFilter = searchParams.get('filter') || 'all';
  const [filter, setFilter] = useState(initialFilter);
  const [clientId, setClientId] = useState('');

  const { data: clients = [] } = useQuery({
    queryKey: queryKeys.clients(''),
    queryFn: () => apiFetch('/api/clients'),
  });

  const { data: orders = [], isLoading } = useQuery({
    queryKey: queryKeys.orders({ filter, clientId }),
    queryFn: () => {
      const qs = new URLSearchParams();
      if (filter === 'today' || filter === 'week') {
        qs.set('due', filter);
        qs.set('completed', 'false');
      } else if (filter === 'ready') {
        qs.set('ready', 'true');
      } else if (filter === 'completed') {
        qs.set('completed', 'true');
      } else if (filter === 'cancelled') {
        qs.set('cancelled', 'true');
      } else {
        qs.set('completed', 'false');
      }
      if (clientId) qs.set('client_id', clientId);
      return apiFetch(`/api/orders?${qs.toString()}`);
    },
  });

  const selectFilter = (key) => {
    setFilter(key);
    setSearchParams(key === 'all' ? {} : { filter: key }, { replace: true });
  };

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader title="Orders" backTo="/" showHome />

      <div className="stack-md">
        <div className="row-wrap">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={`metro-btn ${filter === f.key ? 'metro-btn-primary' : ''}`}
              onClick={() => selectFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="metro-helper">
          {FILTERS.find((f) => f.key === filter)?.hint}
        </div>

        <select
          className="metro-select"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
        >
          <option value="">All customers</option>
          {clients.map((c) => (
            <option key={c.client_id} value={c.client_id}>
              {c.client_name}
            </option>
          ))}
        </select>

        {isLoading && <MetroLoader />}

        <div className="stack-sm">
          {orders.map((o) => {
            const dueLabel = formatDueLabel(o.next_due);
            const isOverdue = dueLabel.startsWith('Overdue');
            const isToday = dueLabel === 'Today';
            const dueColor = isOverdue
              ? 'var(--tile-overdue)'
              : isToday
                ? 'var(--tile-due-today)'
                : 'var(--tile-neutral)';

            return (
              <button
                key={o.order_id}
                type="button"
                className="metro-surface stack-sm metro-list-item"
                style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
                onClick={() => navigate(`/orders/${o.order_code || o.order_id}`)}
              >
                <div className="row-between">
                  <strong>{o.client_name} · {o.order_code || `#${o.order_id}`}</strong>
                  <StatusChip status={o.status} />
                </div>
                <div className="row-wrap">
                  <span className="metro-chip" style={{ background: dueColor }}>
                    {dueLabel}
                  </span>
                  <span className="metro-helper">
                    {o.garment_count} garment{o.garment_count === 1 ? '' : 's'}
                    {o.ready_count > 0 ? ` · ${o.ready_count} ready` : ''}
                  </span>
                  {o.price_pending && (
                    <span className="metro-chip" style={{ background: 'var(--tile-amber)' }}>
                      Price pending
                    </span>
                  )}
                  {o.rework_count > 0 && (
                    <span className="metro-chip" style={{ background: 'var(--tile-overdue)' }}>
                      {o.rework_count} in rework
                    </span>
                  )}
                </div>
                <div className="row-between">
                  <span className="metro-helper">
                    Total: {formatSubtotal(o.priced_subtotal, o.price_pending)}
                  </span>
                  {o.due > 0 && (
                    <span style={{ fontWeight: 600 }}>Due: {formatINR(o.due)}</span>
                  )}
                </div>
              </button>
            );
          })}

          {!isLoading && orders.length === 0 && (
            <div className="metro-surface">
              <p className="metro-helper" style={{ margin: 0 }}>
                No orders match this filter. Try switching to All.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
