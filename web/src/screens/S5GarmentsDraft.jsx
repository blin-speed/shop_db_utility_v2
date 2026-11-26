import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { queryKeys } from '../api/queryKeys.js';
import { AppHeader } from '../components/AppHeader.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { IconPen, IconPlus, IconTrash } from '../components/Icons.jsx';
import { MeasurementsEditor } from '../components/MeasurementsEditor.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { SketchCanvas } from '../components/SketchCanvas.jsx';
import { clearActiveDraft, getActiveDraft, saveActiveDraft } from '../lib/draftDb.js';
import { formatINR } from '../lib/format.js';
import { S6S7ImportModal } from './S6S7ImportModal.jsx';

function makeGarment(defaultTypeId) {
  return {
    local_id: `g_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    garment_type_id: defaultTypeId,
    work_type: 'New',
    details: '',
    cost: '',
    due_date: '',
    measurements: { fields: {}, custom: [], notes: '' },
    draft_sketch: null,
  };
}

export function S5GarmentsDraft() {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [sketchOpen, setSketchOpen] = useState(false);

  const { data: garmentTypes = [] } = useQuery({
    queryKey: queryKeys.garmentTypes,
    queryFn: () => apiFetch('/api/garment-types'),
  });

  useEffect(() => {
    getActiveDraft().then((d) => {
      if (!d) {
        navigate('/', { replace: true });
        return;
      }
      setDraft(d);
      setLoaded(true);
    });
  }, [navigate]);

  useEffect(() => {
    if (!loaded || !draft || garmentTypes.length === 0) return;
    if (draft.garments.length === 0) {
      setDraft((prev) => ({
        ...prev,
        active_index: 0,
        garments: [makeGarment(garmentTypes[0].garment_type_id)],
      }));
    }
  }, [loaded, draft, garmentTypes]);

  useEffect(() => {
    if (!loaded || !draft) return;
    const timer = setTimeout(() => {
      saveActiveDraft(draft).catch(() => {});
    }, 150);
    return () => clearTimeout(timer);
  }, [loaded, draft]);

  if (!loaded || !draft) {
    return (
      <div className="app-shell">
        <MetroLoader />
      </div>
    );
  }

  const activeIdx = Math.min(draft.active_index || 0, Math.max(0, draft.garments.length - 1));
  const active = draft.garments[activeIdx];
  const activeType = garmentTypes.find((t) => t.garment_type_id === Number(active?.garment_type_id));

  const updateActive = (patch) => {
    setDraft((prev) => ({
      ...prev,
      garments: prev.garments.map((g, i) => (i === activeIdx ? { ...g, ...patch } : g)),
    }));
  };

  const addGarment = () => {
    const defaultId = garmentTypes[0]?.garment_type_id || 1;
    setDraft((prev) => ({
      ...prev,
      active_index: prev.garments.length,
      garments: [...prev.garments, makeGarment(defaultId)],
    }));
  };

  const removeActive = () => {
    if (draft.garments.length <= 1) return;
    setDraft((prev) => {
      const next = prev.garments.filter((_, i) => i !== activeIdx);
      return {
        ...prev,
        active_index: Math.max(0, activeIdx - 1),
        garments: next,
      };
    });
  };

  const hasExistingMeasurements = Boolean(
    active &&
      (Object.values(active.measurements?.fields || {}).some((v) => v?.value !== '' && v?.value != null) ||
        (active.measurements?.custom || []).length > 0),
  );

  const handleReview = async () => {
    await saveActiveDraft(draft);
    navigate('/order/draft/review');
  };

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader
        title={draft.client_name || 'New order'}
        onBack={() => setLeaveOpen(true)}
      />

      <div className="stack-md">
        {/* Garment switcher strip */}
        <div className="row-wrap">
          {draft.garments.map((g, idx) => {
            const t = garmentTypes.find((x) => x.garment_type_id === Number(g.garment_type_id));
            return (
              <button
                key={g.local_id}
                type="button"
                className={`metro-btn ${idx === activeIdx ? 'metro-btn-primary' : ''}`}
                onClick={() => setDraft((prev) => ({ ...prev, active_index: idx }))}
              >
                {idx + 1}. {t?.name || 'Garment'}
              </button>
            );
          })}
          <button type="button" className="metro-btn" onClick={addGarment}>
            <IconPlus /> Add garment
          </button>
        </div>

        {active && (
          <div className="stack-md">
            <div className="metro-surface stack-md">
              <div className="row-between">
                <span className="metro-label" style={{ margin: 0 }}>Garment {activeIdx + 1}</span>
                {draft.garments.length > 1 && (
                  <button
                    type="button"
                    className="metro-icon-btn"
                    aria-label="Remove garment"
                    onClick={removeActive}
                  >
                    <IconTrash />
                  </button>
                )}
              </div>

              <div className="metro-grid-2">
                <div>
                  <label className="metro-label">Garment type</label>
                  <select
                    className="metro-select"
                    value={active.garment_type_id}
                    onChange={(e) => updateActive({ garment_type_id: Number(e.target.value) })}
                  >
                    {garmentTypes.map((t) => (
                      <option key={t.garment_type_id} value={t.garment_type_id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="metro-label">Work type</label>
                  <select
                    className="metro-select"
                    value={active.work_type}
                    onChange={(e) => updateActive({ work_type: e.target.value })}
                  >
                    <option value="New">New</option>
                    <option value="Alteration">Alteration</option>
                    <option value="Repair">Repair</option>
                  </select>
                </div>
              </div>

              <div className="metro-grid-2">
                <div>
                  <label className="metro-label">Price (₹)</label>
                  <input
                    className="metro-input"
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    placeholder="Price pending"
                    value={active.cost}
                    onChange={(e) => updateActive({ cost: e.target.value })}
                  />
                  <div className="metro-helper" style={{ marginTop: 4 }}>
                    {active.cost === '' ? 'Price pending' : formatINR(active.cost)}
                  </div>
                </div>

                <div>
                  <label className="metro-label">Details / fabric</label>
                  <input
                    className="metro-input"
                    placeholder="e.g. Blue chikankari"
                    value={active.details}
                    onChange={(e) => updateActive({ details: e.target.value })}
                  />
                </div>
              </div>

              <div className="row-wrap">
                <button type="button" className="metro-btn" onClick={() => setImportOpen(true)}>
                  Import previous
                </button>
                <button type="button" className="metro-btn" onClick={() => setSketchOpen(true)}>
                  <IconPen /> {active.draft_sketch ? 'Edit sketch' : 'Add sketch'}
                </button>
              </div>

              {active.draft_sketch?.preview_png_base64 && (
                <div>
                  <img
                    src={active.draft_sketch.preview_png_base64}
                    alt="Garment sketch preview"
                    style={{ maxWidth: 220, border: '1px solid var(--border-subtle)', background: '#fff' }}
                  />
                </div>
              )}
            </div>

            <MeasurementsEditor
              templateFields={activeType?.measurement_fields || []}
              value={active.measurements}
              editable
              onChange={(m) => updateActive({ measurements: m })}
            />

            <button
              type="button"
              className="metro-btn metro-btn-primary"
              onClick={handleReview}
            >
              Review order →
            </button>
          </div>
        )}
      </div>

      <S6S7ImportModal
        open={importOpen}
        clientId={draft.client_id}
        garmentTypeId={active?.garment_type_id}
        hasExistingMeasurements={hasExistingMeasurements}
        onApply={(m) => updateActive({ measurements: m })}
        onClose={() => setImportOpen(false)}
      />

      {sketchOpen && active && (
        <div className="metro-backdrop" role="dialog" aria-modal="true">
          <div className="metro-dialog stack-md" style={{ maxWidth: 560 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>Garment sketch</h2>
            <SketchCanvas
              initialVector={active.draft_sketch?.vector || null}
              onSave={(sketchData) => {
                updateActive({ draft_sketch: sketchData });
                setSketchOpen(false);
              }}
              onCancel={() => setSketchOpen(false)}
            />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={leaveOpen}
        title="Leave this order?"
        message="Leave this order? Anything not saved yet will be cleared."
        confirmLabel="Discard order"
        cancelLabel="Keep editing"
        danger
        onConfirm={async () => {
          await clearActiveDraft();
          navigate('/', { replace: true });
        }}
        onCancel={() => setLeaveOpen(false)}
      />
    </div>
  );
}
