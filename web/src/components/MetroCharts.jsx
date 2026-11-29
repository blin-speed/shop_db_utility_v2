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

  const w = 400;
  const h = 180;
  const padLeft = 52;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 26;
  const plotW = w - padLeft - padRight;
  const plotH = h - padTop - padBottom;

  const allVals = [
    ...series.map((p) => Number(p.value || 0)),
    ...compareSeries.map((p) => Number(p.value || 0)),
  ];
  const maxVal = Math.max(...allVals, 1);

  const toCoords = (pts) =>
    pts.map((p, idx) => {
      const x =
        pts.length === 1
          ? padLeft + plotW / 2
          : padLeft + (idx / (pts.length - 1)) * plotW;
      const y = padTop + plotH - (Number(p.value || 0) / maxVal) * plotH;
      return { x, y, day: p.day, value: p.value };
    });

  const mainPts = toCoords(series);
  const cmpPts = toCoords(compareSeries);
  const polyline = mainPts.map((p) => `${p.x},${p.y}`).join(' ');
  const cmpPolyline = cmpPts.map((p) => `${p.x},${p.y}`).join(' ');
  const baseY = padTop + plotH;
  const areaPoints =
    mainPts.length > 1
      ? `${mainPts[0].x},${baseY} ${polyline} ${mainPts[mainPts.length - 1].x},${baseY}`
      : '';

  const active = selectedIdx !== null ? mainPts[selectedIdx] : mainPts[mainPts.length - 1];
  const yTicks = [0, 0.5, 1];
  const xLabelIndices =
    mainPts.length <= 1
      ? [0]
      : mainPts.length === 2
        ? [0, 1]
        : [0, Math.floor((mainPts.length - 1) / 2), mainPts.length - 1];

  const shortDay = (iso) => {
    const parts = String(iso).split('-');
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (parts.length === 2) {
      return `${months[Number(parts[1]) - 1] || parts[1]} '${parts[0].slice(2)}`;
    }
    if (parts.length === 3) {
      return `${Number(parts[2])} ${months[Number(parts[1]) - 1] || parts[1]}`;
    }
    return iso;
  };

  return (
    <div className="stack-sm">
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {yTicks.map((f) => {
          const gy = padTop + plotH - f * plotH;
          const labelVal = Math.round(maxVal * f);
          return (
            <g key={f}>
              <line
                x1={padLeft}
                x2={w - padRight}
                y1={gy}
                y2={gy}
                stroke="var(--border-subtle)"
                strokeWidth="1"
              />
              <text
                x={padLeft - 6}
                y={gy + 3}
                textAnchor="end"
                fontSize="9"
                fill="var(--ink-secondary)"
              >
                {formatValue(labelVal)}
              </text>
            </g>
          );
        })}

        {xLabelIndices.map((idx) => {
          const pt = mainPts[idx];
          if (!pt) return null;
          return (
            <text
              key={idx}
              x={pt.x}
              y={h - 6}
              textAnchor={idx === 0 ? 'start' : idx === mainPts.length - 1 ? 'end' : 'middle'}
              fontSize="9"
              fill="var(--ink-secondary)"
            >
              {shortDay(pt.day)}
            </text>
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
            y1={padTop}
            y2={baseY}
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
      <div className="row-between metro-helper">
        <span>
          {active ? `${selectedIdx !== null ? 'Selected' : 'Latest'}: ${shortDay(active.day)}` : ''}
          {compareSeries.length > 0 ? ' · Dashed: prior year' : ''}
        </span>
        {active && <strong style={{ color: 'var(--ink-primary)' }}>{formatValue(active.value)}</strong>}
      </div>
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
