import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { invalidatePrefixes, queryKeys } from '../api/queryKeys.js';
import { AppHeader } from '../components/AppHeader.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { StatusChip } from '../components/StatusChip.jsx';
import { formatINR } from '../lib/format.js';

export function S14DeliveryPicker() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');

  const { data: candidates = [], isLoading } = useQuery({
    queryKey: queryKeys.deliveryCandidates,
    queryFn: () => apiFetch('/api/delivery/candidates'),
    refetchOnMount: 'always',
  });

  const { data: allClients = [] } = useQuery({
    queryKey: queryKeys.clients(q),
    queryFn: () => apiFetch(`/api/clients?q=${encodeURIComponent(q)}`),
    enabled: q.trim().length > 0,
  });

  const list = q.trim().length > 0 ? allClients : candidates;

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader title="Commence delivery" backTo="/" showHome />
      <div className="stack-md">
        <input
          className="metro-input"
          placeholder="Search any customer…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {!q.trim() && (
          <div className="metro-label">Ready for trial or pickup, or with dues</div>
        )}
        {isLoading && <MetroLoader />}
        <div className="stack-sm">
          {list.map((c) => (
            <button
              key={c.client_id}
              type="button"
              className="metro-surface row-between"
              style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
              onClick={() => navigate(`/deliver/${c.client_id}`)}
            >
              <div>
                <strong>{c.client_name}</strong>
                {c.phone_no && <div className="metro-helper">{c.phone_no}</div>}
                {c.ready_order_codes?.length > 0 && (
                  <div className="metro-helper">Ready: {c.ready_order_codes.join(', ')}</div>
                )}
              </div>
              <div style={{ textAlign: 'right' }}>
                {c.ready_count > 0 && (
                  <span className="metro-chip" style={{ background: 'var(--tile-ready)', marginRight: 6 }}>
                    {c.ready_count} ready
                  </span>
                )}
                {c.total_due > 0 && (
                  <span className="metro-chip" style={{ background: 'var(--tile-due-today)' }}>
                    {formatINR(c.total_due)} due
                  </span>
                )}
              </div>
            </button>
          ))}
          {!isLoading && list.length === 0 && (
            <p className="metro-helper">No customers waiting for delivery or payment.</p>
          )}
        </div>
      </div>
    </div>
  );
}

export function S14DeliveryClient() {
  const { clientId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [selectedIds, setSelectedIds] = useState([]);
  const [inlinePrices, setInlinePrices] = useState({});
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('Cash');
  const [targetOrderId, setTargetOrderId] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [doneSummary, setDoneSummary] = useState(null);
  const [error, setError] = useState('');

  const payReqIdRef = useRef(crypto.randomUUID());
  const abortRef = useRef(null);

  const { data: state, isLoading } = useQuery({
    queryKey: queryKeys.deliveryClient(clientId),
    queryFn: () => apiFetch(`/api/delivery/${clientId}`),
    refetchOnMount: 'always',
  });

  useEffect(() => {
    if (!state) return;
    setPreviewing(true);
    const timer = setTimeout(async () => {
      if (abortRef.current) abortRef.current.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      const parsedPrices = {};
      for (const [gid, val] of Object.entries(inlinePrices)) {
        if (val !== '' && val != null && !Number.isNaN(Number(val))) {
          parsedPrices[Number(gid)] = Number(val);
        }
      }

      const numAmt = Number(amount || 0);
      try {
        const res = await apiFetch('/api/delivery/preview', {
          method: 'POST',
          signal: ctrl.signal,
          body: {
            client_id: Number(clientId),
            garment_prices: Object.keys(parsedPrices).length ? parsedPrices : null,
            payment:
              numAmt > 0
                ? {
                    amount: numAmt,
                    method,
                    order_id: targetOrderId ? Number(targetOrderId) : null,
                  }
                : null,
          },
        });
        setPreview(res);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          // ignore transient preview error
        }
      } finally {
        if (abortRef.current === ctrl) {
          setPreviewing(false);
        }
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [clientId, state, inlinePrices, amount, method, targetOrderId]);

  const confirmMut = useMutation({
    mutationFn: () => {
      const parsedPrices = {};
      for (const [gid, val] of Object.entries(inlinePrices)) {
        if (val !== '' && val != null) parsedPrices[Number(gid)] = Number(val);
      }
      const numAmt = Number(amount || 0);
      return apiFetch('/api/delivery/confirm', {
        method: 'POST',
        body: {
          client_id: Number(clientId),
          garment_ids: selectedIds,
          garment_prices: Object.keys(parsedPrices).length ? parsedPrices : null,
          payment:
            numAmt > 0
              ? {
                  amount: numAmt,
                  method,
                  order_id: targetOrderId ? Number(targetOrderId) : null,
                  request_id: payReqIdRef.current,
                }
              : null,
        },
      });
    },
    onSuccess: async (res) => {
      await invalidatePrefixes(queryClient, [
        ['home'],
        ['orders'],
        ['order'],
        ['garment'],
        ['delivery'],
        ['clients'],
        ['client', Number(clientId)],
        ['payments'],
        ['stats'],
      ]);
      setDoneSummary({
        garmentsCount: selectedIds.length,
        paidAmount: Number(amount || 0),
        paymentId: res.payment_id,
      });
      navigate(`/deliver/${clientId}`, { replace: true });
    },
    onError: (err) => setError(err?.detail || 'Could not complete handover.'),
  });

  if (doneSummary) {
    return (
      <div className="app-shell metro-turnstile-in">
        <AppHeader
          title="Handover recorded"
          onBack={() => navigate('/', { replace: true })}
          showHome
        />
        <div className="metro-surface stack-md" style={{ maxWidth: 460 }}>
          <h2 style={{ margin: 0 }}>Done!</h2>
          <p style={{ margin: 0 }}>
            Handed over {doneSummary.garmentsCount} garment{doneSummary.garmentsCount === 1 ? '' : 's'}
            {doneSummary.paidAmount > 0 ? ` and recorded ${formatINR(doneSummary.paidAmount)}.` : '.'}
          </p>
          <button
            type="button"
            className="metro-btn metro-btn-primary"
            onClick={() => navigate('/', { replace: true })}
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  if (isLoading || !state) {
    return (
      <div className="app-shell">
        <AppHeader title="Deliver" backTo="/deliver" showHome />
        <MetroLoader />
      </div>
    );
  }

  const toggleGarment = (gid) => {
    setSelectedIds((prev) =>
      prev.includes(gid) ? prev.filter((x) => x !== gid) : [...prev, gid],
    );
  };

  const missingPriceSelected = state.ready_garments.some(
    (g) =>
      selectedIds.includes(g.garment_id) &&
      g.garment_cost == null &&
      (inlinePrices[g.garment_id] === undefined || inlinePrices[g.garment_id] === ''),
  );

  const nothingSelected = selectedIds.length === 0 && Number(amount || 0) <= 0;
  const shownDue = preview?.total_due ?? state.total_due;
  const shownCredit = preview?.credit ?? state.credit;
  const shownOrders = preview?.orders ?? state.orders;

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader title={`Deliver · ${state.client_name}`} backTo="/deliver" showHome />

      <div className="stack-md">
        {error && <div className="metro-banner metro-banner-danger">{error}</div>}

        <div className="metro-surface stack-sm">
          <div className="metro-label">Ready garments</div>
          {state.ready_garments.length === 0 && (
            <p className="metro-helper" style={{ margin: 0 }}>No garments in Trial or Ready.</p>
          )}
          {state.ready_garments.map((g) => {
            const checked = selectedIds.includes(g.garment_id);
            const needsPrice = g.garment_cost == null;
            return (
              <div key={g.garment_id} className="metro-surface-alt stack-sm">
                <label className="row-between" style={{ cursor: 'pointer' }}>
                  <span className="row-wrap">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleGarment(g.garment_id)}
                    />
                    <span>
                      <strong>{g.garment_type_name}</strong> ({g.order_code || `#${g.order_id}`})
                      {(g.details || g.work_type) && (
                        <span className="metro-helper" style={{ display: 'block' }}>
                          {g.work_type}{g.details ? ` · ${g.details}` : ''}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="row-wrap">
                    <StatusChip status={g.status} />
                    <strong>{formatINR(g.garment_cost)}</strong>
                  </span>
                </label>

                {checked && needsPrice && (
                  <div>
                    <label className="metro-label">Add a price before handing this over</label>
                    <input
                      className="metro-input"
                      type="number"
                      min="0"
                      step="any"
                      inputMode="decimal"
                      placeholder="Enter price (₹)"
                      value={inlinePrices[g.garment_id] ?? ''}
                      onChange={(e) =>
                        setInlinePrices((prev) => ({ ...prev, [g.garment_id]: e.target.value }))
                      }
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="metro-surface stack-md">
          <div className="metro-label">Payment (optional)</div>
          <div className="metro-grid-2">
            <div>
              <label className="metro-label">Amount (₹)</label>
              <input
                className="metro-input"
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                placeholder="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div>
              <label className="metro-label">Method</label>
              <select
                className="metro-select"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
              >
                <option value="Cash">Cash</option>
                <option value="UPI">UPI</option>
                <option value="Card">Card</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>

          <div>
            <label className="metro-label">Apply to order</label>
            <select
              className="metro-select"
              value={targetOrderId}
              onChange={(e) => setTargetOrderId(e.target.value)}
            >
              <option value="">Oldest unpaid first (FIFO)</option>
              {state.orders.map((o) => (
                <option key={o.order_id} value={o.order_id}>
                  Order {o.order_code || `#${o.order_id}`} (Due {o.due != null ? formatINR(o.due) : 'Pending'})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="metro-surface stack-sm">
          <div className="row-between">
            <span className="metro-label" style={{ margin: 0 }}>Live allocation preview</span>
            {previewing && <div style={{ width: 80 }}><MetroLoader /></div>}
          </div>
          {shownOrders.length === 0 && (
            <p className="metro-helper" style={{ margin: 0 }}>No unpaid or active orders.</p>
          )}
          {shownOrders.map((o) => (
            <div key={o.order_id} className="row-between">
              <span>
                Order {o.order_code || `#${o.order_id}`}
                {o.total_cost != null ? ` (${formatINR(o.total_cost)})` : ''}
              </span>
              <span>
                Paid {formatINR(o.paid)} / Due {o.due != null ? formatINR(o.due) : 'Pending'}
              </span>
            </div>
          ))}
          {shownOrders.length > 0 && (
            <div className="row-between" style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 6 }}>
              <strong>Total due</strong>
              <strong>{formatINR(shownDue)}</strong>
            </div>
          )}
          {shownCredit > 0 && (
            <div className="metro-banner metro-banner-info" style={{ margin: 0 }}>
              Customer credit after payment: {formatINR(shownCredit)}
            </div>
          )}
          {selectedIds.length > 0 && shownDue > 0 && (
            <div className="metro-banner metro-banner-warn" style={{ margin: 0 }}>
              {formatINR(shownDue)} will still be due after this handover.
            </div>
          )}
        </div>

        {nothingSelected && (
          <p className="metro-helper" style={{ margin: 0 }}>
            Tick a garment to hand over, or enter a payment amount.
          </p>
        )}

        <button
          type="button"
          className="metro-btn metro-btn-primary"
          disabled={nothingSelected || missingPriceSelected || previewing || confirmMut.isPending}
          onClick={() => confirmMut.mutate()}
        >
          {confirmMut.isPending ? 'Saving…' : 'Confirm handover'}
        </button>
      </div>
    </div>
  );
}
