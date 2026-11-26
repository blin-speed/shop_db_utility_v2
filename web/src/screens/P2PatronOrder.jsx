import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { queryKeys } from '../api/queryKeys.js';
import { IconBack } from '../components/Icons.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { formatDateShort, formatDueLabel, formatINR } from '../lib/format.js';

export function P2PatronOrder() {
  const { token, id } = useParams();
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

  const order = (data.orders || []).find(
    (o) => String(o.order_code) === String(id) || String(o.order_id) === String(id),
  );

  return (
    <div className="app-shell" style={{ background: '#f4f4f4', color: '#111111', paddingTop: 12 }}>
      <header className="app-header" style={{ borderColor: '#d4d4d4' }}>
        <div className="app-header-left">
          <button
            type="button"
            className="metro-icon-btn"
            aria-label="Back"
            style={{ color: '#111111' }}
            onClick={() => navigate(`/p/${token}`, { replace: true })}
          >
            <IconBack />
          </button>
          <h1 className="app-header-title">Order {id}</h1>
        </div>
      </header>

      {!order ? (
        <div className="metro-surface" style={{ background: '#ffffff', color: '#111111' }}>
          Order not found.
        </div>
      ) : (
        <div className="stack-md">
          <div className="metro-surface stack-sm" style={{ background: '#ffffff', color: '#111111', borderColor: '#d4d4d4' }}>
            <div className="row-between">
              <span>Placed</span>
              <strong>{formatDateShort(order.order_date)}</strong>
            </div>
            {order.show_garment_costs && order.total != null && (
              <div className="row-between">
                <span>Total</span>
                <strong>{formatINR(order.total)}</strong>
              </div>
            )}
            {order.show_garment_costs && order.advance > 0 && (
              <div className="row-between">
                <span>Advance</span>
                <strong>{formatINR(order.advance)}</strong>
              </div>
            )}
            <div className="row-between">
              <span>Due</span>
              <strong>{order.price_pending || order.due == null ? 'TBD' : formatINR(order.due)}</strong>
            </div>
          </div>

          <div className="stack-sm">
            {(order.garments || []).map((g, idx) => (
              <div
                key={idx}
                className="metro-surface row-between"
                style={{ background: '#ffffff', color: '#111111', borderColor: '#d4d4d4' }}
              >
                <div>
                  <strong>{g.type}</strong>
                  <div style={{ fontSize: 13, color: '#525252' }}>
                    {g.status} · {formatDueLabel(g.due_date)}
                  </div>
                </div>
                {order.show_garment_costs && (
                  <strong>{g.cost == null ? 'TBD' : formatINR(g.cost)}</strong>
                )}
              </div>
            ))}
          </div>

          {data.shop?.phone && (
            <footer style={{ fontSize: 13, color: '#525252', paddingTop: 12 }}>
              {data.shop.name} · {data.shop.phone}
            </footer>
          )}
        </div>
      )}
    </div>
  );
}
