import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { invalidatePrefixes, queryKeys } from '../api/queryKeys.js';
import { AppHeader } from '../components/AppHeader.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { IconLock, IconPen, IconPrint } from '../components/Icons.jsx';
import { MeasurementsEditor } from '../components/MeasurementsEditor.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { SketchCanvas } from '../components/SketchCanvas.jsx';
import { StatusChip } from '../components/StatusChip.jsx';
import { Toast } from '../components/Toast.jsx';
import { formatDateShort, formatDueLabel, formatINR, formatMeasurement } from '../lib/format.js';

const RANK = { Received: 1, Cutting: 2, Stitching: 3, Trial: 4, Ready: 5, Delivered: 6, Cancelled: 0 };

function getNextStatus(status, workType) {
  if (workType === 'Alteration') {
    if (status === 'Received') return 'Stitching';
    if (status === 'Stitching') return 'Ready';
    return null;
  }
  const seq = ['Received', 'Cutting', 'Stitching', 'Trial', 'Ready'];
  const idx = seq.indexOf(status);
  return idx >= 0 && idx < seq.length - 1 ? seq[idx + 1] : null;
}

export function S12GarmentWorkbench() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [editingMeas, setEditingMeas] = useState(false);
  const [measDraft, setMeasDraft] = useState(null);
  const [costInput, setCostInput] = useState('');
  const [detailsInput, setDetailsInput] = useState('');
  const [dirty, setDirty] = useState(false);

  const [moveOpen, setMoveOpen] = useState(false);
  const [moveTarget, setMoveTarget] = useState('Stitching');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [sketchOpen, setSketchOpen] = useState(false);
  const [loadedVector, setLoadedVector] = useState(null);
  const [toast, setToast] = useState(null);

  const { data: garment, isLoading } = useQuery({
    queryKey: queryKeys.garment(id),
    queryFn: () => apiFetch(`/api/garments/${id}`),
  });

  const { data: history } = useQuery({
    queryKey: queryKeys.garmentHistory(id),
    queryFn: () => apiFetch(`/api/garments/${id}/history`),
    enabled: historyOpen,
  });

  useEffect(() => {
    if (garment) {
      setMeasDraft(garment.measurements || { fields: {}, custom: [], notes: '' });
      setCostInput(garment.garment_cost != null ? String(garment.garment_cost) : '');
      setDetailsInput(garment.details || '');
      setDirty(false);
      setEditingMeas(false);
    }
  }, [garment]);

  const statusMut = useMutation({
    mutationFn: ({ status, note }) =>
      apiFetch('/api/garments/status', {
        method: 'POST',
        body: { garment_ids: [Number(id)], status, note: note || null },
      }),
    onSuccess: async (_res, vars) => {
      const prevStatus = garment?.status;
      await invalidatePrefixes(queryClient, [
        ['home'],
        ['orders'],
        ['order', garment?.order_id],
        ['garment'],
        ['delivery'],
        ['stats'],
      ]);
      if (!vars.isUndo && prevStatus && prevStatus !== vars.status) {
        setToast({
          message: `Moved to ${vars.status}`,
          actionLabel: 'Undo',
          onAction: () =>
            statusMut.mutate({
              status: prevStatus,
              note: 'Undo status change',
              isUndo: true,
            }),
        });
      }
    },
    onError: (err) => setToast({ message: err?.detail || 'Could not update status.' }),
  });

  const patchMut = useMutation({
    mutationFn: (payload) =>
      apiFetch(`/api/garments/${id}`, { method: 'PATCH', body: payload }),
    onSuccess: async () => {
      setDirty(false);
      setEditingMeas(false);
      await invalidatePrefixes(queryClient, [
        ['home'],
        ['orders'],
        ['order', garment?.order_id],
        ['garment', Number(id)],
        ['garment', Number(id), 'history'],
        ['delivery'],
        ['advanced', 'changeLog'],
      ]);
      setToast({ message: 'Saved changes.' });
    },
    onError: (err) => setToast({ message: err?.detail || 'Could not save changes.' }),
  });

  const openSketchEditor = async () => {
    const first = garment?.sketches?.[0];
    if (first?.source_key) {
      try {
        const vec = await apiFetch(`/api/sketches/${first.source_key}`);
        setLoadedVector(vec);
      } catch {
        setLoadedVector(null);
      }
    } else {
      setLoadedVector(null);
    }
    setSketchOpen(true);
  };

  if (isLoading || !garment) {
    return (
      <div className="app-shell">
        <AppHeader title="Garment" backTo="/orders" showHome />
        <MetroLoader />
      </div>
    );
  }

  const nextStatus = getNextStatus(garment.status, garment.work_type);
  const costLocked = Boolean(garment.first_delivered_at);
  const isBackwards = RANK[moveTarget] < RANK[garment.status];

  const overflowItems = [];
  if (garment.status === 'Delivered') {
    overflowItems.push({
      label: 'Send back for rework',
      onClick: () => {
        setMoveTarget('Stitching');
        setMoveOpen(true);
      },
    });
  } else if (garment.status !== 'Cancelled' && !costLocked) {
    overflowItems.push({
      label: 'Cancel garment',
      onClick: () => setCancelOpen(true),
    });
  }

  const orderRouteId = garment.order_code || garment.order_id;

  const handleBack = () => {
    if (dirty) {
      setLeaveOpen(true);
    } else {
      navigate(`/orders/${orderRouteId}`, { replace: true });
    }
  };

  return (
    <>
      <div className="app-shell metro-turnstile-in">
        <AppHeader
          title={`${garment.client_name} · ${orderRouteId}`}
          onBack={handleBack}
          showHome
          overflowItems={overflowItems}
        />

        <div className="stack-md">
          {/* Sibling switcher */}
          {garment.siblings?.length > 1 && (
            <div className="row-wrap">
              {garment.siblings.map((s) => (
                <button
                  key={s.garment_id}
                  type="button"
                  className={`metro-btn ${s.garment_id === garment.garment_id ? 'metro-btn-primary' : ''}`}
                  onClick={() => navigate(`/garments/${s.garment_id}`, { replace: true })}
                >
                  {s.garment_type_name}
                </button>
              ))}
            </div>
          )}

          {/* Status & Next step */}
          <div className="metro-surface stack-md">
            <div className="row-between">
              <div>
                <h2 style={{ margin: 0, fontSize: 20 }}>{garment.garment_type_name}</h2>
                <div className="metro-helper">
                  {garment.work_type} · Due {formatDueLabel(garment.due_date)}
                </div>
              </div>
              <StatusChip status={garment.status} />
            </div>

            <div className="row-wrap">
              {nextStatus && (
                <button
                  type="button"
                  className="metro-btn metro-btn-primary"
                  onClick={() => statusMut.mutate({ status: nextStatus })}
                >
                  Next: {nextStatus} →
                </button>
              )}
              {garment.status !== 'Cancelled' && (
                <button
                  type="button"
                  className="metro-btn"
                  onClick={() => {
                    setMoveTarget('Stitching');
                    setMoveOpen(true);
                  }}
                >
                  Move to…
                </button>
              )}
            </div>
          </div>

          {/* Price & Details */}
          <div className="metro-surface stack-sm">
            <div className="metro-grid-2">
              <div>
                <label className="metro-label">
                  Price (₹) {costLocked && <IconLock size={12} />}
                </label>
                <input
                  className="metro-input"
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  disabled={costLocked}
                  value={costInput}
                  placeholder="Price pending"
                  onChange={(e) => {
                    setCostInput(e.target.value);
                    setDirty(true);
                  }}
                />
                {costLocked && <div className="metro-helper">Locked after handover</div>}
              </div>
              <div>
                <label className="metro-label">Details</label>
                <input
                  className="metro-input"
                  value={detailsInput}
                  onChange={(e) => {
                    setDetailsInput(e.target.value);
                    setDirty(true);
                  }}
                />
              </div>
            </div>
            {dirty && !editingMeas && (
              <button
                type="button"
                className="metro-btn metro-btn-primary"
                onClick={() =>
                  patchMut.mutate({
                    ...(costLocked ? {} : { garment_cost: costInput === '' ? null : Number(costInput) }),
                    details: detailsInput,
                  })
                }
              >
                Save details
              </button>
            )}
          </div>

          {/* S13 Measurements */}
          <div className="row-between">
            <span className="metro-label" style={{ margin: 0 }}>Measurements</span>
            <div className="row-wrap">
              <button type="button" className="metro-btn" onClick={() => window.print()}>
                <IconPrint /> Print sheet
              </button>
              <button
                type="button"
                className={`metro-btn ${editingMeas ? 'metro-btn-primary' : ''}`}
                onClick={() => setEditingMeas((v) => !v)}
              >
                {editingMeas ? 'Cancel edit' : 'Edit measurements'}
              </button>
            </div>
          </div>

          <MeasurementsEditor
            templateFields={garment.garment_type?.measurement_fields || []}
            value={measDraft || { fields: {}, custom: [], notes: '' }}
            editable={editingMeas}
            onChange={(m) => {
              setMeasDraft(m);
              setDirty(true);
            }}
          />

          {editingMeas && (
            <button
              type="button"
              className="metro-btn metro-btn-primary"
              onClick={() =>
                patchMut.mutate({
                  measurements: measDraft,
                  ...(costLocked ? {} : { garment_cost: costInput === '' ? null : Number(costInput) }),
                  details: detailsInput,
                })
              }
            >
              Save measurements
            </button>
          )}

          {/* Sketches */}
          <div className="metro-surface stack-sm">
            <div className="row-between">
              <span className="metro-label" style={{ margin: 0 }}>Sketch</span>
              <button type="button" className="metro-btn" onClick={openSketchEditor}>
                <IconPen /> {garment.sketches?.length ? 'Edit sketch' : 'Add sketch'}
              </button>
            </div>
            {garment.sketches?.[0]?.preview_key && (
              <img
                src={`/api/sketches/${garment.sketches[0].preview_key}`}
                alt="Garment sketch"
                style={{ maxWidth: 260, background: '#fff', border: '1px solid var(--border-subtle)' }}
              />
            )}
          </div>

          {/* Collapsed History */}
          <div className="metro-surface stack-sm">
            <button
              type="button"
              className="metro-btn"
              onClick={() => setHistoryOpen((v) => !v)}
            >
              {historyOpen ? 'Hide history' : 'Show history'}
            </button>
            {historyOpen && history && (
              <div className="stack-sm">
                <div className="metro-label">Status log</div>
                {history.status_log.map((l) => (
                  <div key={l.log_id} className="metro-helper">
                    {formatDateShort(l.at)} — <strong>{l.status}</strong>
                    {l.note ? ` (${l.note})` : ''}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Move-to modal */}
        <ConfirmDialog
          open={moveOpen}
          title={isBackwards ? 'Why is this garment going back?' : 'Move garment status'}
          confirmLabel="Update status"
          requireReason={isBackwards}
          reasonPlaceholder="e.g. Sleeve feels tight"
          onConfirm={(reason) => {
            setMoveOpen(false);
            statusMut.mutate({ status: moveTarget, note: reason });
          }}
          onCancel={() => setMoveOpen(false)}
        >
          <div>
            <label className="metro-label">Target status</label>
            <select
              className="metro-select"
              value={moveTarget}
              onChange={(e) => setMoveTarget(e.target.value)}
            >
              {['Received', 'Cutting', 'Stitching', 'Trial', 'Ready'].map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </ConfirmDialog>

        <ConfirmDialog
          open={cancelOpen}
          title="Cancel this garment?"
          message="Cancelled garments cannot be reactivated."
          confirmLabel="Cancel garment"
          danger
          onConfirm={() => {
            setCancelOpen(false);
            statusMut.mutate({ status: 'Cancelled' });
          }}
          onCancel={() => setCancelOpen(false)}
        />

        <ConfirmDialog
          open={leaveOpen}
          title="Discard unsaved changes?"
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          danger
          onConfirm={() => {
            setLeaveOpen(false);
            navigate(`/orders/${orderRouteId}`, { replace: true });
          }}
          onCancel={() => setLeaveOpen(false)}
        />

        {sketchOpen && (
          <div className="metro-backdrop" role="dialog" aria-modal="true">
            <div className="metro-dialog stack-md" style={{ maxWidth: 560 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>Garment sketch</h2>
              <SketchCanvas
                initialVector={loadedVector}
                onSave={async (sketchData) => {
                  const uploaded = await apiFetch('/api/sketches', {
                    method: 'POST',
                    body: {
                      source_json: sketchData.vector,
                      preview_png_base64: sketchData.preview_png_base64,
                    },
                  });
                  setSketchOpen(false);
                  patchMut.mutate({ sketches: [uploaded] });
                }}
                onCancel={() => setSketchOpen(false)}
              />
            </div>
          </div>
        )}

        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </div>

      {/* Print-only measurement sheet (clean white paper, black ink via print.css) */}
      <div className="metro-print-sheet">
        <h1>{garment.client_name} — Order {orderRouteId}</h1>
        <p>
          <strong>{garment.garment_type_name}</strong> ({garment.work_type}) ·{' '}
          {garment.details || ''} · Cost: {formatINR(garment.garment_cost)}
        </p>
        <div className="metro-print-grid">
          {(garment.garment_type?.measurement_fields || []).map((f) => {
            const entry = measDraft?.fields?.[f.field];
            return (
              <div key={f.field} style={{ borderBottom: '1px solid #ccc', padding: '6px 0' }}>
                <span>{f.label}: </span>
                <strong>{formatMeasurement(entry?.value, entry?.unit || f.unit || 'in')}</strong>
              </div>
            );
          })}
          {(measDraft?.custom || []).map((c, idx) => (
            <div key={idx} style={{ borderBottom: '1px solid #ccc', padding: '6px 0' }}>
              <span>{c.label}: </span>
              <strong>{formatMeasurement(c.value, c.unit || 'in')}</strong>
            </div>
          ))}
        </div>
        {measDraft?.notes && <p style={{ marginTop: 12 }}>Notes: {measDraft.notes}</p>}
      </div>
    </>
  );
}
