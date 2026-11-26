import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { queryKeys } from '../api/queryKeys.js';
import { AppHeader } from '../components/AppHeader.jsx';
import {
  MetroBarList,
  MetroGaugeCard,
  MetroLineChart,
  MetroSegmentedBar,
} from '../components/MetroCharts.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { Tile } from '../components/Tile.jsx';
import { formatINR } from '../lib/format.js';

const METHOD_COLORS = {
  Cash: '#2e7d32',
  UPI: '#0f6cbd',
  Card: '#6b4fa0',
  'Bank Transfer': '#008272',
  Other: '#5d6770',
};

const METRIC_COLOR = {
  earnings: 'var(--tile-primary)',
  deliveries: 'var(--tile-ready)',
  orders: 'var(--tile-trial)',
};

export function S16Statistics() {
  const navigate = useNavigate();
  const [period, setPeriod] = useState('month');
  const [metric, setMetric] = useState('earnings');
  const [duesOpen, setDuesOpen] = useState(false);

  const { data: stats, isLoading } = useQuery({
    queryKey: queryKeys.statsOverview(period),
    queryFn: () => apiFetch(`/api/stats/overview?period=${period}`),
  });

  const { data: duesList = [] } = useQuery({
    queryKey: queryKeys.statsDues,
    queryFn: () => apiFetch('/api/stats/dues'),
    enabled: duesOpen,
  });

  const series = stats?.series?.[metric] || [];
  const compareSeries = stats?.compare_series?.[metric] || [];

  let earningsDelta = null;
  if (stats?.prev_earnings != null && stats.prev_earnings > 0) {
    const pct = ((stats.total_earnings - stats.prev_earnings) / stats.prev_earnings) * 100;
    earningsDelta = `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% vs prior`;
  }

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader title="Statistics" backTo="/" showHome />

      <div className="stack-md">
        <div className="row-between">
          <div className="row-wrap">
            {[
              { k: 'month', l: 'This month' },
              { k: 'year', l: 'This year' },
              { k: 'all', l: 'All time' },
            ].map((p) => (
              <button
                key={p.k}
                type="button"
                className={`metro-btn ${period === p.k ? 'metro-btn-primary' : ''}`}
                onClick={() => setPeriod(p.k)}
              >
                {p.l}
              </button>
            ))}
          </div>
          {earningsDelta && (
            <span
              className="metro-chip"
              style={{
                background: earningsDelta.startsWith('+') ? 'var(--tile-success)' : 'var(--tile-overdue)',
              }}
            >
              {earningsDelta}
            </span>
          )}
        </div>

        {isLoading && <MetroLoader />}

        {stats && (
          <>
            {/* Executive KPI Hero Strip */}
            <div className="metro-grid-auto">
              <Tile
                color={metric === 'earnings' ? 'var(--tile-primary)' : 'var(--tile-delivered)'}
                style={{ minHeight: 94 }}
                onClick={() => setMetric('earnings')}
              >
                <span className="metro-tile-value">{formatINR(stats.total_earnings)}</span>
                <div>
                  <div className="metro-tile-title">Net Collected</div>
                  <div className="metro-tile-sub">Billed {formatINR(stats.billed_total)}</div>
                </div>
              </Tile>
              <Tile
                color={metric === 'deliveries' ? 'var(--tile-ready)' : 'var(--tile-delivered)'}
                style={{ minHeight: 94 }}
                onClick={() => setMetric('deliveries')}
              >
                <span className="metro-tile-value">{stats.total_deliveries}</span>
                <div>
                  <div className="metro-tile-title">Deliveries</div>
                  <div className="metro-tile-sub">Avg {stats.avg_turnaround_days}d turnaround</div>
                </div>
              </Tile>
              <Tile
                color={metric === 'orders' ? 'var(--tile-trial)' : 'var(--tile-delivered)'}
                style={{ minHeight: 94 }}
                onClick={() => setMetric('orders')}
              >
                <span className="metro-tile-value">{stats.total_orders}</span>
                <div>
                  <div className="metro-tile-title">Orders</div>
                  <div className="metro-tile-sub">AOV {formatINR(stats.avg_order_value)}</div>
                </div>
              </Tile>
              <Tile
                color="var(--tile-due-today)"
                style={{ minHeight: 94 }}
                onClick={() => setDuesOpen(true)}
              >
                <span className="metro-tile-value">{formatINR(stats.outstanding_dues)}</span>
                <div>
                  <div className="metro-tile-title">Outstanding Dues</div>
                  <div className="metro-tile-sub">Tap for receivables</div>
                </div>
              </Tile>
            </div>

            {/* Interactive Trend Chart */}
            <div className="metro-surface stack-sm">
              <div className="row-between">
                <span className="metro-label" style={{ margin: 0 }}>
                  {metric} performance {period === 'year' ? '(dashed: prior year)' : ''}
                </span>
                <span className="metro-helper">Tap points for exact figures</span>
              </div>
              <MetroLineChart
                series={series}
                compareSeries={compareSeries}
                color={METRIC_COLOR[metric]}
                formatValue={(v) => (metric === 'earnings' ? formatINR(v) : String(v))}
              />
            </div>

            {/* Operational SLA & Quality Gauges */}
            <div className="metro-grid-2">
              <MetroGaugeCard
                label="Collection Efficiency"
                valueText={`${stats.collection_rate_pct}%`}
                pct={stats.collection_rate_pct}
                color="var(--tile-primary)"
                sub={`${formatINR(stats.total_earnings)} / ${formatINR(stats.billed_total)}`}
              />
              <MetroGaugeCard
                label="On-Time Delivery SLA"
                valueText={`${stats.on_time_pct}%`}
                pct={stats.on_time_pct}
                color="var(--tile-success)"
                sub="Target ≥ 90%"
              />
              <MetroGaugeCard
                label="Rework Rate"
                valueText={`${stats.rework_pct}%`}
                pct={stats.rework_pct}
                color={stats.rework_pct > 10 ? 'var(--tile-overdue)' : 'var(--tile-ready)'}
                sub="Lower is better"
              />
              <MetroGaugeCard
                label="Avg Order Value (AOV)"
                valueText={formatINR(stats.avg_order_value)}
                pct={100}
                color="var(--tile-trial)"
                sub={`${stats.total_orders} orders`}
              />
            </div>

            {/* Mix & Payment Channels */}
            <div className="metro-grid-2">
              <div className="metro-surface stack-sm">
                <div className="metro-label">Garment Mix</div>
                <MetroBarList items={stats.garment_mix} color="var(--tile-primary)" />
              </div>
              <div className="metro-surface stack-sm">
                <div className="metro-label">Work Type Mix</div>
                <MetroBarList items={stats.work_type_mix || []} color="var(--tile-ready)" />
              </div>
            </div>

            <div className="metro-surface stack-sm">
              <div className="metro-label">Payment Channel Mix</div>
              <MetroSegmentedBar
                segments={stats.payment_mix.map((m) => ({
                  ...m,
                  formatted: formatINR(m.value),
                  color: METHOD_COLORS[m.label] || '#5d6770',
                }))}
              />
            </div>

            {/* Top Customers Leaderboard */}
            {(stats.top_clients || []).length > 0 && (
              <div className="metro-surface stack-sm">
                <div className="metro-label">Top Customers by Billed Revenue</div>
                <div className="stack-sm">
                  {stats.top_clients.map((c, idx) => (
                    <button
                      key={c.client_id}
                      type="button"
                      className="metro-surface-alt row-between metro-list-item"
                      style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
                      onClick={() => navigate(`/clients/${c.client_id}`)}
                    >
                      <span>
                        <strong>#{idx + 1} {c.client_name}</strong>
                        <span className="metro-helper" style={{ marginLeft: 8 }}>
                          {c.orders} order{c.orders === 1 ? '' : 's'}
                        </span>
                      </span>
                      <strong>{formatINR(c.revenue)}</strong>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {duesOpen && (
        <div className="metro-backdrop" role="dialog" aria-modal="true">
          <div className="metro-dialog stack-md">
            <div className="row-between">
              <h2 style={{ margin: 0, fontSize: 18 }}>Who owes me</h2>
              <button type="button" className="metro-btn" onClick={() => setDuesOpen(false)}>
                Close
              </button>
            </div>
            <div className="stack-sm">
              {duesList.map((d) => (
                <button
                  key={d.client_id}
                  type="button"
                  className="metro-surface-alt row-between"
                  style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
                  onClick={() => {
                    setDuesOpen(false);
                    navigate(`/deliver/${d.client_id}`);
                  }}
                >
                  <span>{d.client_name}</span>
                  <strong>{formatINR(d.total_due)}</strong>
                </button>
              ))}
              {duesList.length === 0 && (
                <p className="metro-helper">No outstanding dues.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
