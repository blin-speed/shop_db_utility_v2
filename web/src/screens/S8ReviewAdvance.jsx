import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { invalidatePrefixes, queryKeys } from '../api/queryKeys.js';
import { AppHeader } from '../components/AppHeader.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { clearActiveDraft, getActiveDraft, saveActiveDraft } from '../lib/draftDb.js';
import { formatINR, getTodayIstIso } from '../lib/format.js';

export function S8ReviewAdvance() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [missingDueOpen, setMissingDueOpen] = useState(false);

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

  const todayIso = getTodayIstIso();
  const hasPendingPrice = draft.garments.some((g) => g.cost === '' || g.cost == null);
  const hasMissingDue = draft.garments.some((g) => !g.due_date);

  const performSave = async () => {
    setSaving(true);
    setError('');
    try {
      const garmentsPayload = [];
      for (const g of draft.garments) {
        let sketches = null;
        if (g.draft_sketch) {
          const uploaded = await apiFetch('/api/sketches', {
            method: 'POST',
            body: {
              source_json: g.draft_sketch.vector,
              preview_png_base64: g.draft_sketch.preview_png_base64,
            },
          });
          sketches = [uploaded];
        }
        garmentsPayload.push({
          garment_type_id: Number(g.garment_type_id),
          work_type: g.work_type,
          due_date: g.due_date ? `${g.due_date}T18:00:00+05:30` : null,
          cost: g.cost === '' || g.cost == null ? null : Number(g.cost),
          measurements: g.measurements || { fields: {}, custom: [], notes: '' },
          details: g.details || null,
          sketches,
        });
      }

      const advAmt = Number(draft.advance?.amount || 0);
      const advancePayload =
        advAmt > 0
          ? {
              amount: advAmt,
              method: draft.advance?.method || 'Cash',
              date: draft.advance?.date ? `${draft.advance.date}T12:00:00+05:30` : null,
              notes: draft.advance?.notes || null,
              request_id: draft.advance_request_id,
            }
          : null;

      const res = await apiFetch('/api/orders', {
        method: 'POST',
        body: {
          client_id: draft.client_id,
          new_client: draft.new_client,
          order_date: draft.order_date ? `${draft.order_date}T12:00:00+05:30` : null,
          discount: Number(draft.discount || 0),
          notes: draft.notes || null,
          garments: garmentsPayload,
          advance: advancePayload,
          request_id: draft.client_request_id,
        },
      });

      await invalidatePrefixes(queryClient, [
        ['home'],
        ['orders'],
        ['clients'],
        ['client', res.client_id],
        ['delivery'],
        ['payments'],
        ['stats'],
      ]);
      await clearActiveDraft();
      navigate(`/order/done/${res.order_code || res.order_id}`, { replace: true, state: res });
    } catch (err) {
      setError(err?.detail || 'Could not reach the server. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    const hasPastDue = draft.garments.some((g) => g.due_date && g.due_date < todayIso);
    if (hasPastDue) {
      setError('Due date cannot be in the past.');
      return;
    }
    if (hasMissingDue) {
      setMissingDueOpen(true);
      return;
    }
    await performSave();
  };

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader
        title="Review order"
        backTo="/order/draft/garments"
        overflowItems={[
          { label: 'Cancel order', onClick: () => setCancelOpen(true) },
        ]}
      />

      <div className="stack-md" style={{ maxWidth: 640 }}>
        {error && <div className="metro-banner metro-banner-danger">{error}</div>}
        {hasPendingPrice && (
          <div className="metro-banner metro-banner-warn">
            Price pending — add the remaining prices before handover.
          </div>
        )}

        <div className="metro-surface stack-md">
          <div className="metro-label">Garments &amp; due dates</div>
          {draft.garments.map((g, idx) => {
            const t = garmentTypes.find((x) => x.garment_type_id === Number(g.garment_type_id));
            return (
              <div key={g.local_id} className="metro-surface-alt stack-sm">
                <div className="row-between">
                  <strong>{idx + 1}. {t?.name || 'Garment'} ({g.work_type})</strong>
                  <span>{g.cost === '' ? 'Price pending' : formatINR(g.cost)}</span>
                </div>
                <div>
                  <label className="metro-label">Due date</label>
                  <input
                    className="metro-input"
                    type="date"
                    min={todayIso}
                    value={g.due_date || ''}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        garments: prev.garments.map((item, i) =>
                          i === idx ? { ...item, due_date: e.target.value } : item,
                        ),
                      }))
                    }
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="metro-surface stack-md">
          <div className="metro-grid-2">
            <div>
              <label className="metro-label">Discount (₹)</label>
              <input
                className="metro-input"
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                value={draft.discount ?? 0}
                onChange={(e) => setDraft((prev) => ({ ...prev, discount: e.target.value }))}
              />
            </div>
            <div>
              <label className="metro-label">Order date</label>
              <input
                className="metro-input"
                type="date"
                value={draft.order_date || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, order_date: e.target.value }))}
              />
            </div>
          </div>

          <div>
            <label className="metro-label">Order notes</label>
            <textarea
              className="metro-textarea"
              value={draft.notes || ''}
              onChange={(e) => setDraft((prev) => ({ ...prev, notes: e.target.value }))}
            />
          </div>
        </div>

        <div className="metro-surface stack-md">
          <div className="metro-label">Optional advance</div>
          <div className="metro-grid-2">
            <div>
              <label className="metro-label">Advance amount (₹)</label>
              <input
                className="metro-input"
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                placeholder="0"
                value={draft.advance?.amount || ''}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    advance: { ...prev.advance, amount: e.target.value },
                  }))
                }
              />
            </div>
            <div>
              <label className="metro-label">Method</label>
              <select
                className="metro-select"
                value={draft.advance?.method || 'Cash'}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    advance: { ...prev.advance, method: e.target.value },
                  }))
                }
              >
                <option value="Cash">Cash</option>
                <option value="UPI">UPI</option>
                <option value="Card">Card</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>
        </div>

        <button
          type="button"
          className="metro-btn metro-btn-primary"
          disabled={saving}
          onClick={handleSave}
        >
          {saving ? 'Saving…' : 'Save order'}
        </button>
      </div>

      <ConfirmDialog
        open={missingDueOpen}
        title="Save order without due date?"
        message="One or more garments do not have a due date set. Save this order anyway?"
        confirmLabel="Save anyway"
        cancelLabel="Add due dates"
        onConfirm={() => {
          setMissingDueOpen(false);
          performSave();
        }}
        onCancel={() => setMissingDueOpen(false)}
      />

      <ConfirmDialog
        open={cancelOpen}
        title="Leave this order?"
        message="Leave this order? Anything not saved yet will be cleared."
        confirmLabel="Discard order"
        cancelLabel="Keep editing"
        danger
        onConfirm={async () => {
          await clearActiveDraft();
          navigate('/', { replace: true });
        }}
        onCancel={() => setCancelOpen(false)}
      />
    </div>
  );
}
