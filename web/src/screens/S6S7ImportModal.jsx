import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { queryKeys } from '../api/queryKeys.js';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { formatDateShort, formatMeasurement } from '../lib/format.js';

export function S6S7ImportModal({
  open,
  clientId,
  garmentTypeId,
  hasExistingMeasurements,
  onApply,
  onClose,
}) {
  const [scope, setScope] = useState(clientId ? 'client' : 'all');
  const [selected, setSelected] = useState(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);

  const { data: sets = [], isLoading } = useQuery({
    queryKey: queryKeys.measurementSets({ clientId, garmentTypeId, scope }),
    queryFn: () => {
      const qs = new URLSearchParams({
        garment_type_id: String(garmentTypeId),
        scope,
      });
      if (clientId) qs.set('client_id', String(clientId));
      return apiFetch(`/api/measurement-sets?${qs.toString()}`);
    },
    enabled: open && Boolean(garmentTypeId),
  });

  if (!open) return null;

  const applySet = (item) => {
    const src = item.measurements || { fields: {}, custom: [], notes: '' };
    const nextFields = {};
    for (const [k, entry] of Object.entries(src.fields || {})) {
      nextFields[k] = {
        value: entry.value,
        unit: entry.unit || 'in',
        was_value: entry.value,
        was_unit: entry.unit || 'in',
      };
    }
    onApply({
      fields: nextFields,
      custom: (src.custom || []).map((c) => ({ ...c })),
      notes: src.notes || '',
    });
    setSelected(null);
    onClose();
  };

  const handleUseClick = (item) => {
    if (hasExistingMeasurements) {
      setConfirmOverwrite(true);
    } else {
      applySet(item);
    }
  };

  return (
    <div className="metro-backdrop" role="dialog" aria-modal="true">
      <div className="metro-dialog stack-md" style={{ maxWidth: 520 }}>
        <div className="row-between">
          <h2 style={{ margin: 0, fontSize: 18 }}>
            {selected ? 'Measurement set' : 'Import measurements'}
          </h2>
          <button
            type="button"
            className="metro-btn"
            onClick={() => {
              if (selected) setSelected(null);
              else onClose();
            }}
          >
            {selected ? 'Back' : 'Close'}
          </button>
        </div>

        {!selected ? (
          <>
            <div className="row-wrap">
              {clientId && (
                <button
                  type="button"
                  className={`metro-btn ${scope === 'client' ? 'metro-btn-primary' : ''}`}
                  onClick={() => setScope('client')}
                >
                  This customer
                </button>
              )}
              <button
                type="button"
                className={`metro-btn ${scope === 'all' ? 'metro-btn-primary' : ''}`}
                onClick={() => setScope('all')}
              >
                All customers
              </button>
            </div>

            {isLoading && <MetroLoader />}
            <div className="stack-sm">
              {sets.map((s) => (
                <button
                  key={s.garment_id}
                  type="button"
                  className="metro-surface-alt row-between"
                  style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
                  onClick={() => setSelected(s)}
                >
                  <div>
                    <strong>{s.client_name} · #{s.order_id}</strong>
                    <div className="metro-helper">
                      {formatDateShort(s.order_date)} · {s.work_type}
                      {s.details ? ` · ${s.details}` : ''}
                    </div>
                  </div>
                  <span className="metro-helper">Inspect →</span>
                </button>
              ))}
              {!isLoading && sets.length === 0 && (
                <p className="metro-helper">No previous measurement sets found for this garment type.</p>
              )}
            </div>
          </>
        ) : (
          <div className="stack-md">
            <div className="metro-helper">
              {selected.client_name} · Order #{selected.order_id} · {formatDateShort(selected.order_date)}
            </div>
            <div className="metro-surface-alt stack-sm">
              {Object.entries(selected.measurements?.fields || {}).map(([k, v]) => (
                <div key={k} className="row-between">
                  <span style={{ textTransform: 'capitalize' }}>{k.replaceAll('_', ' ')}</span>
                  <strong>{formatMeasurement(v.value, v.unit || 'in')}</strong>
                </div>
              ))}
              {(selected.measurements?.custom || []).map((c, idx) => (
                <div key={idx} className="row-between">
                  <span>{c.label}</span>
                  <strong>{formatMeasurement(c.value, c.unit || 'in')}</strong>
                </div>
              ))}
              {selected.measurements?.notes && (
                <p className="metro-helper" style={{ margin: 0 }}>{selected.measurements.notes}</p>
              )}
            </div>
            <button
              type="button"
              className="metro-btn metro-btn-primary"
              onClick={() => handleUseClick(selected)}
            >
              Use for this garment
            </button>
          </div>
        )}

        <ConfirmDialog
          open={confirmOverwrite}
          title="Replace measurements?"
          message="Replace the measurements already typed for this garment?"
          confirmLabel="Replace"
          onConfirm={() => {
            setConfirmOverwrite(false);
            if (selected) applySet(selected);
          }}
          onCancel={() => setConfirmOverwrite(false)}
        />
      </div>
    </div>
  );
}
