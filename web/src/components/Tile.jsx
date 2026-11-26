import { getTiltHandlers } from '../lib/tilt.js';

export function Tile({
  color = 'var(--tile-primary)',
  className = '',
  onClick,
  children,
  style,
  type = 'button',
  ...rest
}) {
  const tilt = getTiltHandlers();
  return (
    <div className={`metro-tile-wrap ${className}`}>
      <button
        type={type}
        className="metro-tile"
        style={{ background: color, ...style }}
        onClick={onClick}
        {...tilt}
        {...rest}
      >
        {children}
      </button>
    </div>
  );
}
