import { useEffect, useRef, useState } from 'react';
import { IconEraser, IconPen, IconTrash, IconUndo } from './Icons.jsx';

const COLORS = ['#111111', '#0f6cbd', '#c4262e', '#008272'];

export function SketchCanvas({
  initialVector = null,
  onSave,
  onCancel,
}) {
  const canvasRef = useRef(null);
  const [strokes, setStrokes] = useState(initialVector?.strokes || []);
  const activeStrokeRef = useRef(null);
  const [tool, setTool] = useState('pen');
  const [color, setColor] = useState('#111111');

  const drawAll = (strokeList) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    const w = rect.width || 300;
    const h = rect.height || 200;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    for (const s of strokeList) {
      if (!s.points || s.points.length === 0) continue;
      ctx.beginPath();
      ctx.strokeStyle = s.tool === 'eraser' ? '#ffffff' : s.color;
      ctx.lineWidth = Math.max(1.5, (s.width || 0.0045) * w);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const [x0, y0] = s.points[0];
      ctx.moveTo(x0 * w, y0 * h);
      for (let i = 1; i < s.points.length; i += 1) {
        ctx.lineTo(s.points[i][0] * w, s.points[i][1] * h);
      }
      if (s.points.length === 1) {
        ctx.lineTo(x0 * w + 0.1, y0 * h + 0.1);
      }
      ctx.stroke();
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawAll(strokes);
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [strokes]);

  const toNorm = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    return [Number(x.toFixed(4)), Number(y.toFixed(4))];
  };

  const handleDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = toNorm(e);
    activeStrokeRef.current = {
      tool,
      color: tool === 'eraser' ? '#ffffff' : color,
      width: tool === 'eraser' ? 0.028 : 0.0045,
      points: [pt],
    };
    drawAll([...strokes, activeStrokeRef.current]);
  };

  const handleMove = (e) => {
    if (!activeStrokeRef.current) return;
    activeStrokeRef.current.points.push(toNorm(e));
    drawAll([...strokes, activeStrokeRef.current]);
  };

  const handleUp = () => {
    if (!activeStrokeRef.current) return;
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    setStrokes((prev) => [...prev, finished]);
  };

  const handleSave = () => {
    const canvas = canvasRef.current;
    const vector = { version: 1, aspect: 1.5, strokes };
    const preview_png_base64 = canvas ? canvas.toDataURL('image/png') : '';
    onSave({ vector, preview_png_base64 });
  };

  return (
    <div className="stack-sm">
      <div className="row-wrap">
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className="metro-btn"
            aria-label={`Color ${c}`}
            style={{
              minWidth: 44,
              padding: 0,
              background: c,
              border: tool === 'pen' && color === c ? '3px solid var(--tile-primary)' : '1px solid var(--border-input)',
            }}
            onClick={() => {
              setTool('pen');
              setColor(c);
            }}
          >
            <IconPen />
          </button>
        ))}
        <button
          type="button"
          className={`metro-btn ${tool === 'eraser' ? 'metro-btn-primary' : ''}`}
          onClick={() => setTool('eraser')}
        >
          <IconEraser /> Eraser
        </button>
        <button
          type="button"
          className="metro-btn"
          disabled={strokes.length === 0}
          onClick={() => setStrokes((s) => s.slice(0, -1))}
        >
          <IconUndo /> Undo
        </button>
        <button
          type="button"
          className="metro-btn"
          disabled={strokes.length === 0}
          onClick={() => setStrokes([])}
        >
          <IconTrash /> Clear
        </button>
      </div>

      <canvas
        ref={canvasRef}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        style={{
          width: '100%',
          aspectRatio: '3 / 2',
          background: '#ffffff',
          border: '1px solid var(--border-input)',
          touchAction: 'none',
          display: 'block',
        }}
      />

      <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
        {onCancel && (
          <button type="button" className="metro-btn" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="button" className="metro-btn metro-btn-primary" onClick={handleSave}>
          Save sketch
        </button>
      </div>
    </div>
  );
}
