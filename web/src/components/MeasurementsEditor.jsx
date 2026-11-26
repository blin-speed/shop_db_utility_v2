import {
  convertMeasurement,
  formatMeasurement,
  formatMeasurementDiff,
} from '../lib/format.js';
import { IconPlus, IconTrash } from './Icons.jsx';

const INCH_STEPS = [-1, -0.5, -0.25, 0.25, 0.5, 1];
const CM_STEPS = [-2, -1, -0.5, 0.5, 1, 2];

export function MeasurementsEditor({
  templateFields = [],
  value = { fields: {}, custom: [], notes: '' },
  editable = false,
  onChange,
}) {
  const fieldsMap = value.fields || {};
  const customList = value.custom || [];
  const notes = value.notes || '';

  const grouped = templateFields.reduce((acc, f) => {
    const grp = f.group || 'Measurements';
    if (!acc[grp]) acc[grp] = [];
    acc[grp].push(f);
    return acc;
  }, {});

  const updateField = (key, patch) => {
    const prev = fieldsMap[key] || { value: '', unit: 'in' };
    onChange({
      ...value,
      fields: {
        ...fieldsMap,
        [key]: { ...prev, ...patch },
      },
    });
  };

  const toggleUnit = (key, defaultUnit) => {
    const entry = fieldsMap[key] || { value: '', unit: defaultUnit || 'in' };
    const fromUnit = entry.unit || defaultUnit || 'in';
    const toUnit = fromUnit === 'in' ? 'cm' : 'in';
    const nextVal =
      entry.value === '' || entry.value == null
        ? ''
        : convertMeasurement(entry.value, fromUnit, toUnit);
    updateField(key, { unit: toUnit, value: nextVal });
  };

  const stepField = (key, defaultUnit, delta) => {
    const entry = fieldsMap[key] || { value: '', unit: defaultUnit || 'in' };
    const unit = entry.unit || defaultUnit || 'in';
    const current = entry.value === '' || entry.value == null ? 0 : Number(entry.value);
    const next = Math.max(0, Number((current + delta).toFixed(3)));
    updateField(key, { value: next, unit });
  };

  const updateCustom = (idx, patch) => {
    const next = customList.map((c, i) => (i === idx ? { ...c, ...patch } : c));
    onChange({ ...value, custom: next });
  };

  const addCustom = () => {
    onChange({
      ...value,
      custom: [...customList, { label: '', value: '', unit: 'in' }],
    });
  };

  const removeCustom = (idx) => {
    onChange({
      ...value,
      custom: customList.filter((_, i) => i !== idx),
    });
  };

  return (
    <div className="stack-md">
      {Object.entries(grouped).map(([groupName, items]) => (
        <div key={groupName} className="metro-surface stack-sm">
          <div className="metro-label">{groupName}</div>
          {items.map((f) => {
            const entry = fieldsMap[f.field] || { value: '', unit: f.unit || 'in' };
            const unit = entry.unit || f.unit || 'in';
            const diffText = formatMeasurementDiff(
              entry.value,
              unit,
              entry.was_value,
              entry.was_unit,
            );
            const steps = unit === 'cm' ? CM_STEPS : INCH_STEPS;

            return (
              <div key={f.field} className="stack-sm" style={{ paddingBottom: 8, borderBottom: '1px solid var(--border-subtle)' }}>
                <div className="row-between">
                  <div>
                    <strong>{f.label}</strong>
                    {diffText && (
                      <span
                        className="metro-chip"
                        style={{ marginLeft: 8, background: 'var(--tile-amber)' }}
                      >
                        {diffText}
                      </span>
                    )}
                    {entry.was_value != null && (
                      <span className="metro-helper" style={{ marginLeft: 8 }}>
                        was {formatMeasurement(entry.was_value, entry.was_unit || unit)}
                      </span>
                    )}
                  </div>
                  {!editable ? (
                    <span style={{ fontWeight: 600 }}>
                      {formatMeasurement(entry.value, unit)}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="metro-btn"
                      style={{ minHeight: 34, padding: '0 10px' }}
                      onClick={() => toggleUnit(f.field, f.unit)}
                    >
                      {unit}
                    </button>
                  )}
                </div>

                {editable && (
                  <>
                    <div className="row-wrap">
                      <input
                        className="metro-input"
                        style={{ flex: 1 }}
                        type="number"
                        step="any"
                        inputMode="decimal"
                        value={entry.value ?? ''}
                        placeholder={`Value in ${unit}`}
                        onChange={(e) => {
                          const raw = e.target.value;
                          updateField(f.field, {
                            unit,
                            value: raw === '' ? '' : Number(raw),
                          });
                        }}
                      />
                      <span className="metro-helper" style={{ minWidth: 64, textAlign: 'right' }}>
                        {formatMeasurement(entry.value, unit)}
                      </span>
                    </div>
                    <div className="metro-stepper-grid">
                      {steps.map((delta) => (
                        <button
                          key={delta}
                          type="button"
                          className="metro-stepper-btn"
                          onClick={() => stepField(f.field, f.unit, delta)}
                        >
                          {delta > 0 ? `+${delta}` : delta}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      ))}

      {(customList.length > 0 || editable) && (
        <div className="metro-surface stack-sm">
          <div className="row-between">
            <span className="metro-label" style={{ margin: 0 }}>Custom measurements</span>
            {editable && (
              <button type="button" className="metro-btn" onClick={addCustom}>
                <IconPlus /> Add
              </button>
            )}
          </div>
          {customList.map((c, idx) => (
            <div key={idx} className="row-wrap">
              {!editable ? (
                <div className="row-between" style={{ width: '100%' }}>
                  <span>{c.label}</span>
                  <strong>{formatMeasurement(c.value, c.unit || 'in')}</strong>
                </div>
              ) : (
                <>
                  <input
                    className="metro-input"
                    style={{ flex: 2 }}
                    placeholder="Label (e.g. Tassel drop)"
                    value={c.label || ''}
                    onChange={(e) => updateCustom(idx, { label: e.target.value })}
                  />
                  <input
                    className="metro-input"
                    style={{ flex: 1 }}
                    type="number"
                    step="any"
                    inputMode="decimal"
                    placeholder="Value"
                    value={c.value ?? ''}
                    onChange={(e) =>
                      updateCustom(idx, { value: e.target.value === '' ? '' : Number(e.target.value) })
                    }
                  />
                  <button
                    type="button"
                    className="metro-icon-btn"
                    aria-label="Remove custom measurement"
                    onClick={() => removeCustom(idx)}
                  >
                    <IconTrash />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {(notes || editable) && (
        <div className="metro-surface stack-sm">
          <label className="metro-label">Measurement notes</label>
          {!editable ? (
            <p style={{ margin: 0 }}>{notes}</p>
          ) : (
            <textarea
              className="metro-textarea"
              value={notes}
              placeholder="Fit notes, seam allowances, preferences…"
              onChange={(e) => onChange({ ...value, notes: e.target.value })}
            />
          )}
        </div>
      )}
    </div>
  );
}
