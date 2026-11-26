export function MetroLoader({ label = 'Loading' }) {
  return (
    <div className="metro-loader-track" role="status" aria-label={label}>
      <span className="metro-loader-dot" />
      <span className="metro-loader-dot" />
      <span className="metro-loader-dot" />
      <span className="metro-loader-dot" />
      <span className="metro-loader-dot" />
    </div>
  );
}
