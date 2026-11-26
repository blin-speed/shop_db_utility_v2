const STATUS_COLOR = {
  Received: 'var(--tile-neutral)',
  Cutting: 'var(--tile-primary)',
  Stitching: 'var(--tile-primary)',
  Trial: 'var(--tile-trial)',
  Ready: 'var(--tile-ready)',
  Delivered: 'var(--tile-delivered)',
  Cancelled: 'var(--tile-overdue)',
  Active: 'var(--tile-primary)',
};

export function StatusChip({ status, label }) {
  const color = STATUS_COLOR[status] || 'var(--tile-neutral)';
  return (
    <span className="metro-chip" style={{ background: color }}>
      {label || status}
    </span>
  );
}
