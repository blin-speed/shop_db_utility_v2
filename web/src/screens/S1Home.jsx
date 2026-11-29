import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { queryKeys } from '../api/queryKeys.js';
import { AppHeader } from '../components/AppHeader.jsx';
import { LiveTile } from '../components/LiveTile.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { Tile } from '../components/Tile.jsx';
import {
  IconPayments,
  IconPlus,
  IconRuler,
  IconSettings,
  IconStats,
  IconSync,
  IconUsers,
} from '../components/Icons.jsx';
import { clearActiveDraft, getActiveDraft } from '../lib/draftDb.js';
import { formatDateShort } from '../lib/format.js';

export function S1Home() {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(null);

  const { data: auth } = useQuery({
    queryKey: queryKeys.authStatus,
    queryFn: () => apiFetch('/api/auth/status'),
  });

  const { data: home, isLoading } = useQuery({
    queryKey: queryKeys.home,
    queryFn: () => apiFetch('/api/home'),
  });

  useEffect(() => {
    getActiveDraft().then(setDraft).catch(() => {});
  }, []);

  const handleDiscardDraft = async () => {
    await clearActiveDraft();
    setDraft(null);
  };

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader title={auth?.shop_name || 'Tailor Shop'} />
      {isLoading && <MetroLoader />}

      {draft && (
        <div className="metro-banner metro-banner-info">
          <span>
            Unsaved order for <strong>{draft.client_name || 'customer'}</strong> ({draft.garments?.length || 0} garments)
          </span>
          <div className="row-wrap">
            <button
              type="button"
              className="metro-btn"
              onClick={() => navigate('/order/draft/garments')}
            >
              Resume
            </button>
            <button type="button" className="metro-btn" onClick={handleDiscardDraft}>
              Discard
            </button>
          </div>
        </div>
      )}

      <div className="metro-home-grid">
        {/* 1. New order */}
        <Tile
          color="var(--tile-primary)"
          className="metro-home-tile-1"
          onClick={() => navigate('/order/new')}
        >
          <div className="row-between">
            <span className="metro-tile-title">New order</span>
            <IconPlus />
          </div>
          <span className="metro-tile-sub">Take measurements &amp; sketches</span>
        </Tile>

        {/* 2. Active Orders (Live Flip) */}
        <LiveTile
          color="var(--tile-ready)"
          mode="flip"
          intervalMs={4300}
          className="metro-home-tile-2"
          onClick={() => navigate('/orders')}
          front={
            <>
              <span className="metro-tile-value">{home?.active_orders ?? '—'}</span>
              <div>
                <div className="metro-tile-title">Active orders</div>
                <div className="metro-tile-sub">In workshop</div>
              </div>
            </>
          }
          back={
            <>
              <span className="metro-tile-title">Latest active</span>
              <span className="metro-tile-sub">{home?.active_snippet || '—'}</span>
            </>
          }
        />

        {/* 3. Due today (Live Peek) */}
        <LiveTile
          color={home?.overdue > 0 ? 'var(--tile-overdue)' : 'var(--tile-due-today)'}
          mode="peek"
          intervalMs={5100}
          className="metro-home-tile-3"
          onClick={() => navigate('/orders?filter=today')}
          front={
            <>
              <span className="metro-tile-value">{home?.due_today ?? '—'}</span>
              <div>
                <div className="metro-tile-title">
                  {home?.overdue > 0 ? `Due (${home.overdue} late)` : 'Due today'}
                </div>
                <div className="metro-tile-sub">Garments due</div>
              </div>
            </>
          }
          back={
            <>
              <span className="metro-tile-title">Up next</span>
              <span className="metro-tile-sub">{home?.due_snippet || '—'}</span>
            </>
          }
        />

        {/* 4. Ready for pickup (Live Flip) */}
        <LiveTile
          color="var(--tile-success)"
          mode="flip"
          intervalMs={5900}
          className="metro-home-tile-4"
          onClick={() => navigate('/orders?filter=ready')}
          front={
            <>
              <span className="metro-tile-value">{home?.ready_garments ?? '—'}</span>
              <div>
                <div className="metro-tile-title">Ready for pickup</div>
                <div className="metro-tile-sub">Trial / Ready items</div>
              </div>
            </>
          }
          back={
            <>
              <span className="metro-tile-title">Ready customers</span>
              <span className="metro-tile-sub">{home?.ready_snippet || '—'}</span>
            </>
          }
        />

        {/* 5. Commence delivery (Live Peek) */}
        <LiveTile
          color="var(--tile-trial)"
          mode="peek"
          intervalMs={6700}
          className="metro-home-tile-5"
          onClick={() => navigate('/deliver')}
          front={
            <>
              <span className="metro-tile-value">{home?.clients_waiting ?? '—'}</span>
              <div>
                <div className="metro-tile-title">Commence delivery</div>
                <div className="metro-tile-sub">Handover &amp; pay</div>
              </div>
            </>
          }
          back={
            <>
              <span className="metro-tile-title">Waiting</span>
              <span className="metro-tile-sub">{home?.waiting_snippet || '—'}</span>
            </>
          }
        />

        {/* 6. Payments */}
        <Tile
          color="var(--tile-neutral)"
          className="metro-home-tile-6"
          onClick={() => navigate('/payments')}
        >
          <IconPayments />
          <span className="metro-tile-title">Payments</span>
        </Tile>

        {/* 7. Clients */}
        <Tile
          color="var(--tile-delivered)"
          className="metro-home-tile-7"
          onClick={() => navigate('/clients')}
        >
          <div className="row-between">
            <span className="metro-tile-value">{home?.total_clients ?? '—'}</span>
            <IconUsers />
          </div>
          <span className="metro-tile-title">Clients</span>
        </Tile>

        {/* 8. Garment types */}
        <Tile
          color="var(--tile-delivered)"
          className="metro-home-tile-8"
          onClick={() => navigate('/types')}
        >
          <div className="row-between">
            <span className="metro-tile-title">Garment types</span>
            <IconRuler />
          </div>
          <span className="metro-tile-sub">{home?.total_garment_types ?? 0} templates</span>
        </Tile>

        {/* 9. Statistics */}
        <Tile
          color="var(--tile-primary)"
          className="metro-home-tile-9"
          onClick={() => navigate('/stats')}
        >
          <IconStats />
          <span className="metro-tile-title">Statistics</span>
        </Tile>

        {/* 10. Advanced */}
        <Tile
          color="var(--tile-delivered)"
          className="metro-home-tile-10"
          onClick={() => navigate('/advanced')}
        >
          <IconSettings />
          <span className="metro-tile-title">Advanced</span>
        </Tile>
      </div>

      <div className="row-between" style={{ marginTop: 14 }}>
        <span className="metro-helper" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <IconSync size={14} />
          Last synced: {home?.last_synced_at ? formatDateShort(home.last_synced_at) : 'Never'}
        </span>
      </div>
    </div>
  );
}
