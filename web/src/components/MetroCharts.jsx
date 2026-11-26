import { useId, useState } from 'react';

export function MetroLineChart({
  series = [],
  compareSeries = [],
  color = 'var(--tile-primary)',
  formatValue = (v) => String(v),
}) {
  const [selectedIdx, setSelectedIdx] = useState(null);
  const gradId = useId();

  if (!series.length) {
    return <p className="metro-helper">No data in this period yet.</p>;
  }

  const w = 360;
  const h = 156;
  const padX = 14;
  const padY = 18;
  const allVals = [
    ...series.map((p) => Number(p.value || 0)),
    ...compareSeries.map((p) => Number(p.value || 0)),
  ];
  const maxVal = Math.max(...allVals, 1);

  const toCoords = (pts) =>
    pts.map((p, idx) => {
      const x =
        pts.length === 1
          ? w / 2
          : padX + (idx / (pts.length - 1)) * (w - padX * 2);
      const y = h - padY - (Number(p.value || 0) / maxVal) * (h - padY * 2);
      return { x, y, day: p.day, value: p.value };
    });

  const mainPts = toCoords(series);
  const cmpPts = toCoords(compareSeries);
  const polyline = mainPts.map((p) => `${p.x},${p.y}`).join(' ');
  const cmpPolyline = cmpPts.map((p) => `${p.x},${p.y}`).join(' ');
  const areaPoints =
    mainPts.length > 1
      ? `${mainPts[0].x},${h - padY} ${polyline} ${mainPts[mainPts.length - 1].x},${h - padY}`
      : '';

  const active = selectedIdx !== null ? mainPts[selectedIdx] : mainPts[mainPts.length - 1];

  return (
    <div className="stack-sm">
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const gy = h - padY - f * (h - padY * 2);
          return (
            <line
              key={f}
              x1={padX}
              x2={w - padX}
              y1={gy}
              y2={gy}
              stroke="var(--border-subtle)"
              strokeWidth="1"
            />
          );
        })}

        {cmpPts.length > 1 && (
          <polyline
            fill="none"
            stroke="var(--ink-secondary)"
            strokeWidth="1.5"
            strokeDasharray="4 4"
            points={cmpPolyline}
          />
        )}

        {areaPoints && (
          <polygon fill={`url(#${gradId})`} points={areaPoints} />
        )}

        {mainPts.length > 1 && (
          <polyline fill="none" stroke={color} strokeWidth="2.5" points={polyline} />
        )}

        {active && (
          <line
            x1={active.x}
            x2={active.x}
            y1={padY}
            y2={h - padY}
            stroke={color}
            strokeOpacity="0.35"
            strokeWidth="1"
          />
        )}

        {mainPts.map((pt, idx) => (
          <rect
            key={pt.day}
            x={pt.x - 3.5}
            y={pt.y - 3.5}
            width="7"
            height="7"
            fill={active?.day === pt.day ? '#ffffff' : color}
            stroke={color}
            strokeWidth="1.5"
            style={{ cursor: 'pointer' }}
            onClick={() => setSelectedIdx(idx)}
          />
        ))}
      </svg>
      {active && (
        <div className="row-between metro-helper">
          <span>{selectedIdx !== null ? 'Selected' : 'Latest'}: {active.day}</span>
          <strong style={{ color: 'var(--ink-primary)' }}>{formatValue(active.value)}</strong>
        </div>
      )}
    </div>
  );
}

export function MetroBarList({ items = [], color = 'var(--tile-primary)' }) {
  if (!items.length) {
    return <p className="metro-helper">No data in this period.</p>;
  }
  const total = items.reduce((acc, i) => acc + Number(i.value || 0), 0) || 1;
  const max = Math.max(...items.map((i) => Number(i.value || 0)), 1);
  return (
    <div className="stack-sm">
      {items.map((item) => {
        const val = Number(item.value || 0);
        const pct = Math.max(4, Math.round((val / max) * 100));
        const share = Math.round((val / total) * 100);
        return (
          <div key={item.label} className="stack-sm" style={{ gap: 4 }}>
            <div className="row-between">
              <span>{item.label}</span>
              <span className="metro-helper">
                {item.formatted ?? item.value} ({share}%)
              </span>
            </div>
            <div style={{ width: '100%', height: 10, background: 'var(--bg-surface-alt)', borderRadius: 1 }}>
              <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 1 }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function MetroSegmentedBar({ segments = [] }) {
  const total = segments.reduce((acc, s) => acc + Number(s.value || 0), 0);
  if (!total) {
    return <p className="metro-helper">No payments in this period.</p>;
  }
  return (
    <div className="stack-sm">
      <div style={{ display: 'flex', width: '100%', height: 14, overflow: 'hidden', borderRadius: 1 }}>
        {segments.map((s) => (
          <div
            key={s.label}
            style={{
              width: `${(Number(s.value || 0) / total) * 100}%`,
              background: s.color,
            }}
            title={`${s.label}: ${s.formatted ?? s.value}`}
          />
        ))}
      </div>
      <div className="row-wrap">
        {segments.map((s) => {
          const share = Math.round((Number(s.value || 0) / total) * 100);
          return (
            <span key={s.label} className="metro-helper" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 10, height: 10, background: s.color, display: 'inline-block' }} />
              {s.label}: {s.formatted ?? s.value} ({share}%)
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function MetroGaugeCard({ label, valueText, pct = 0, color = 'var(--tile-primary)', sub }) {
  const clamped = Math.max(0, Math.min(100, Number(pct || 0)));
  return (
    <div className="metro-surface stack-sm">
      <div className="metro-label" style={{ margin: 0 }}>{label}</div>
      <div className="row-between">
        <strong style={{ fontSize: 24 }}>{valueText}</strong>
        {sub && <span className="metro-helper">{sub}</span>}
      </div>
      <div style={{ width: '100%', height: 6, background: 'var(--bg-surface-alt)', borderRadius: 1 }}>
        <div style={{ width: `${clamped}%`, height: '100%', background: color, borderRadius: 1 }} />
      </div>
    </div>
  );
}
