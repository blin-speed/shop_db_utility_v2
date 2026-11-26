import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { queryKeys } from '../api/queryKeys.js';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { formatDateShort, formatDueLabel, formatINR } from '../lib/format.js';

export function P1PatronOrders() {
  const { token } = useParams();
  const navigate = useNavigate();

  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.patron(token),
    queryFn: () => apiFetch(`/api/patron/${token}`),
    retry: false,
  });

  if (isLoading) {
    return (
      <div className="app-shell" style={{ background: '#f4f4f4', color: '#111111' }}>
        <MetroLoader />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="app-shell" style={{ background: '#f4f4f4', color: '#111111', paddingTop: 24 }}>
        <div className="metro-surface" style={{ background: '#ffffff', color: '#111111' }}>
          <p style={{ margin: 0 }}>
            This order link is no longer active. Please ask the shop for your latest link.
          </p>
        </div>
      </div>
    );
  }

  const hasAnyPending = (data.orders || []).some((o) => o.price_pending || o.due == null);
  const totalDueLabel =
    hasAnyPending && Number(data.total_due || 0) === 0
      ? 'TBD'
      : hasAnyPending
        ? `${formatINR(data.total_due)} + TBD`
        : formatINR(data.total_due);

  return (
    <div className="app-shell" style={{ background: '#f4f4f4', color: '#111111', paddingTop: 12 }}>
      <header className="app-header" style={{ borderColor: '#d4d4d4' }}>
        <h1 className="app-header-title">{data.shop?.name || 'Tailor Shop'}</h1>
      </header>

      <div className="stack-md">
        <div className="metro-surface stack-sm" style={{ background: '#ffffff', color: '#111111', borderColor: '#d4d4d4' }}>
          <div>Hello, <strong>{data.client_name}</strong></div>
          <div className="row-between">
            <span>Total due</span>
            <strong style={{ fontSize: 22 }}>{totalDueLabel}</strong>
          </div>
        </div>

        <div className="stack-sm">
          {(data.orders || []).map((o) => (
            <button
              key={o.order_code}
              type="button"
              className="metro-surface stack-sm metro-list-item"
              style={{
                width: '100%',
                textAlign: 'left',
                cursor: 'pointer',
                background: '#ffffff',
                color: '#111111',
                borderColor: '#d4d4d4',
              }}
              onClick={() => navigate(`/p/${token}/orders/${o.order_code}`)}
            >
              <div className="row-between">
                <strong>Order {o.order_code}</strong>
                <span>{formatDateShort(o.order_date)}</span>
              </div>
              <div className="row-between">
                <span>{(o.garments || []).length} garment{(o.garments || []).length === 1 ? '' : 's'}</span>
                <span>
                  {o.price_pending || o.due == null ? 'Due: TBD' : `Due: ${formatINR(o.due)}`}
                </span>
              </div>
              {(o.garments || []).map((g, idx) => (
                <div key={idx} className="row-between" style={{ fontSize: 13, color: '#525252' }}>
                  <span>{g.type}</span>
                  <span>{g.status} · {formatDueLabel(g.due_date)}</span>
                </div>
              ))}
            </button>
          ))}
          {(data.orders || []).length === 0 && (
            <p style={{ color: '#525252' }}>You have no active orders right now.</p>
          )}
        </div>

        {data.shop?.phone && (
          <footer style={{ fontSize: 13, color: '#525252', paddingTop: 12 }}>
            Questions? Contact {data.shop.name} at {data.shop.phone}
          </footer>
        )}
      </div>
    </div>
  );
}
