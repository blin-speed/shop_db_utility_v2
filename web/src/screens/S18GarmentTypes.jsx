import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { invalidatePrefixes, queryKeys } from '../api/queryKeys.js';
import { AppHeader } from '../components/AppHeader.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { IconArrowDown, IconArrowUp, IconChevronUp, IconPlus, IconTrash } from '../components/Icons.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { Toast } from '../components/Toast.jsx';

export function S18GarmentTypes() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [selectedId, setSelectedId] = useState(null);
  const [name, setName] = useState('');
  const [fields, setFields] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [toast, setToast] = useState(null);

  const { data: types = [], isLoading } = useQuery({
    queryKey: queryKeys.garmentTypes,
    queryFn: () => apiFetch('/api/garment-types'),
  });

  const loadType = (t) => {
    setSelectedId(t.garment_type_id);
    setName(t.name);
    setFields((t.measurement_fields || []).map((f) => ({ ...f })));
    setDirty(false);
  };

  const startNew = () => {
    setSelectedId('new');
    setName('');
    setFields([{ field: 'length', label: 'Length', group: 'Measurements', unit: 'in' }]);
    setDirty(true);
  };

  const guardSwitch = (fn) => {
    if (dirty) {
      setPendingAction(() => fn);
    } else {
      fn();
    }
  };

  const saveMut = useMutation({
    mutationFn: () => {
      const normalizedFields = ensureUniqueFieldKeys(fields);
      if (selectedId === 'new') {
        return apiFetch('/api/garment-types', {
          method: 'POST',
          body: { name, measurement_fields: normalizedFields },
        });
      }
      return apiFetch(`/api/garment-types/${selectedId}`, {
        method: 'PATCH',
        body: { name, measurement_fields: normalizedFields },
      });
    },
    onSuccess: async () => {
      setDirty(false);
      setSelectedId(null);
      await invalidatePrefixes(queryClient, [['garmentTypes'], ['home']]);
      setToast({ message: 'Garment type saved.' });
    },
    onError: (err) => setToast({ message: err?.detail || 'Could not save garment type.' }),
  });

  const deleteMut = useMutation({
    mutationFn: () =>
      apiFetch(`/api/garment-types/${selectedId}`, {
        method: 'PATCH',
        body: { deleted: true },
      }),
    onSuccess: async () => {
      setDeleteOpen(false);
      setDirty(false);
      setSelectedId(null);
      await invalidatePrefixes(queryClient, [['garmentTypes'], ['home']]);
      setToast({ message: 'Garment type deleted.' });
    },
    onError: (err) => {
      setDeleteOpen(false);
      setToast({ message: err?.detail || 'Could not delete garment type.' });
    },
  });

  const moveField = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= fields.length) return;
    const next = [...fields];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    setFields(next);
    setDirty(true);
  };

  const updateField = (idx, patch) => {
    setFields((prev) =>
      prev.map((f, i) => {
        if (i !== idx) return f;
        const merged = { ...f, ...patch };
        if (patch.label !== undefined) {
          const base = slugify(patch.label);
          if (base && (!f.field || f.field.startsWith('field_') || f.field === slugify(f.label))) {
            const taken = new Set(prev.filter((_, j) => j !== idx).map((x) => x.field));
            let candidate = base;
            let n = 2;
            while (taken.has(candidate)) {
              candidate = `${base}_${n}`;
              n += 1;
            }
            merged.field = candidate;
          }
        }
        return merged;
      }),
    );
    setDirty(true);
  };

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader
        title="Garment types"
        onBack={() => guardSwitch(() => navigate('/'))}
        showHome
        rightExtra={
          <button
            type="button"
            className="metro-btn metro-btn-primary"
            onClick={() => guardSwitch(startNew)}
          >
            <IconPlus /> Add
          </button>
        }
      />

      <div className="stack-md">
        {isLoading && <MetroLoader />}

        <div className="row-wrap">
          {types.map((t) => (
            <button
              key={t.garment_type_id}
              type="button"
              className={`metro-btn ${selectedId === t.garment_type_id ? 'metro-btn-primary' : ''}`}
              onClick={() => guardSwitch(() => loadType(t))}
            >
              {t.name}
            </button>
          ))}
        </div>

        {selectedId && (
          <div className="metro-surface stack-md metro-expand-in">
            <div className="row-between">
              <span className="metro-label" style={{ margin: 0 }}>
                {selectedId === 'new' ? 'New garment type' : `Editing: ${name}`}
              </span>
              <div className="row-wrap">
                {selectedId !== 'new' && (
                  <button
                    type="button"
                    className="metro-btn metro-btn-danger"
                    onClick={() => setDeleteOpen(true)}
                  >
                    <IconTrash /> Delete
                  </button>
                )}
                <button
                  type="button"
                  className="metro-btn"
                  aria-label="Minimize"
                  onClick={() => guardSwitch(() => setSelectedId(null))}
                >
                  <IconChevronUp /> Minimize
                </button>
              </div>
            </div>
            <div>
              <label className="metro-label">Type name</label>
              <input
                className="metro-input"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setDirty(true);
                }}
              />
            </div>

            <div className="row-between">
              <span className="metro-label" style={{ margin: 0 }}>Measurement fields</span>
              <button
                type="button"
                className="metro-btn"
                onClick={() => {
                  setFields((prev) => {
                    const taken = new Set(prev.map((x) => x.field));
                    let idx = prev.length + 1;
                    while (taken.has(`field_${idx}`)) idx += 1;
                    return [
                      ...prev,
                      { field: `field_${idx}`, label: '', group: 'Measurements', unit: 'in' },
                    ];
                  });
                  setDirty(true);
                }}
              >
                <IconPlus /> Add field
              </button>
            </div>

            <div className="stack-sm">
              {fields.map((f, idx) => (
                <div key={idx} className="metro-surface-alt stack-sm">
                  <div className="row-wrap">
                    <input
                      className="metro-input"
                      style={{ flex: 2 }}
                      placeholder="Label (e.g. Chest)"
                      value={f.label}
                      onChange={(e) => updateField(idx, { label: e.target.value })}
                    />
                    <input
                      className="metro-input"
                      style={{ flex: 1 }}
                      placeholder="Group"
                      value={f.group || ''}
                      onChange={(e) => updateField(idx, { group: e.target.value })}
                    />
                  </div>
                  <div className="row-between">
                    <button
                      type="button"
                      className="metro-btn"
                      onClick={() => updateField(idx, { unit: f.unit === 'cm' ? 'in' : 'cm' })}
                    >
                      Unit: {f.unit || 'in'}
                    </button>
                    <div className="row-wrap">
                      <button
                        type="button"
                        className="metro-icon-btn"
                        aria-label="Move Up"
                        disabled={idx === 0}
                        onClick={() => moveField(idx, -1)}
                      >
                        <IconArrowUp />
                      </button>
                      <button
                        type="button"
                        className="metro-icon-btn"
                        aria-label="Move Down"
                        disabled={idx === fields.length - 1}
                        onClick={() => moveField(idx, 1)}
                      >
                        <IconArrowDown />
                      </button>
                      <button
                        type="button"
                        className="metro-icon-btn"
                        aria-label="Delete field"
                        onClick={() => {
                          setFields((prev) => prev.filter((_, i) => i !== idx));
                          setDirty(true);
                        }}
                      >
                        <IconTrash />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              className="metro-btn metro-btn-primary"
              disabled={!name.trim() || saveMut.isPending}
              onClick={() => saveMut.mutate()}
            >
              {saveMut.isPending ? 'Saving…' : 'Save garment type'}
            </button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title="Discard unsaved changes?"
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        danger
        onConfirm={() => {
          const fn = pendingAction;
          setPendingAction(null);
          setDirty(false);
          fn?.();
        }}
        onCancel={() => setPendingAction(null)}
      />

      <ConfirmDialog
        open={deleteOpen}
        title={`Delete ${name}?`}
        message="Existing orders using this garment type will keep their data."
        confirmLabel="Delete"
        danger
        onConfirm={() => deleteMut.mutate()}
        onCancel={() => setDeleteOpen(false)}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function ensureUniqueFieldKeys(list) {
  const taken = new Set();
  return list.map((f, idx) => {
    const base = slugify(f.label) || (f.field && f.field.trim()) || `field_${idx + 1}`;
    let candidate = base;
    let n = 2;
    while (taken.has(candidate)) {
      candidate = `${base}_${n}`;
      n += 1;
    }
    taken.add(candidate);
    return { ...f, field: candidate };
  });
}
