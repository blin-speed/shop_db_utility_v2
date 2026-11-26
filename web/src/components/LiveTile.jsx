import { useEffect, useState } from 'react';
import { getTiltHandlers } from '../lib/tilt.js';

export function LiveTile({
  color = 'var(--tile-primary)',
  mode = 'flip',
  intervalMs = 5000,
  className = '',
  onClick,
  front,
  back,
}) {
  const [flipped, setFlipped] = useState(false);
  const tilt = getTiltHandlers();

  useEffect(() => {
    let timer = null;
    const start = () => {
      if (timer) clearInterval(timer);
      timer = setInterval(() => {
        if (document.visibilityState === 'visible') {
          setFlipped((v) => !v);
        }
      }, intervalMs);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        start();
      } else if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [intervalMs]);

  return (
    <div className={`metro-tile-wrap ${className}`}>
      <button
        type="button"
        className="metro-tile"
        style={{ background: color, padding: 0 }}
        onClick={onClick}
        {...tilt}
      >
        <div className="live-tile-viewport">
          {mode === 'flip' ? (
            <div className={`live-tile-flipper ${flipped ? 'is-flipped' : ''}`}>
              <div className="live-tile-face">{front}</div>
              <div className="live-tile-face live-tile-face-back">{back}</div>
            </div>
          ) : (
            <div className={`live-tile-peek-track ${flipped ? 'is-peeking' : ''}`}>
              <div className="live-tile-peek-slide">{front}</div>
              <div className="live-tile-peek-slide">{back}</div>
            </div>
          )}
        </div>
      </button>
    </div>
  );
}
