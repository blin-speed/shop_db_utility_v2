import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { queryKeys } from '../api/queryKeys.js';
import { AppHeader } from '../components/AppHeader.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { createInitialDraft, saveActiveDraft } from '../lib/draftDb.js';
import { formatINR } from '../lib/format.js';

export function S3FindCustomer() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');

  const { data: clients = [], isLoading } = useQuery({
    queryKey: queryKeys.clients(q),
    queryFn: () => apiFetch(`/api/clients?q=${encodeURIComponent(q)}`),
  });

  const pickClient = async (c) => {
    const draft = createInitialDraft({
      client_id: c.client_id,
      client_name: c.client_name,
    });
    await saveActiveDraft(draft);
    navigate('/order/draft/garments');
  };

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader title="Find customer" backTo="/order/new" />
      <div className="stack-md">
        <input
          className="metro-input"
          placeholder="Search name or phone…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus
        />

        {isLoading && <MetroLoader />}

        <div className="stack-sm">
          {clients.map((c) => (
            <button
              key={c.client_id}
              type="button"
              className="metro-surface row-between"
              style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
              onClick={() => pickClient(c)}
            >
              <div>
                <strong>{c.client_name}</strong>
                {c.phone_no && <div className="metro-helper">{c.phone_no}</div>}
              </div>
              {c.total_due > 0 && (
                <span className="metro-chip" style={{ background: 'var(--tile-due-today)' }}>
                  {formatINR(c.total_due)} due
                </span>
              )}
            </button>
          ))}
          {!isLoading && clients.length === 0 && (
            <p className="metro-helper">No matching customers.</p>
          )}
        </div>
      </div>
    </div>
  );
}
