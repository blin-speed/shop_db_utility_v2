import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { invalidatePrefixes, queryKeys } from '../api/queryKeys.js';
import { AppHeader } from '../components/AppHeader.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { IconPlus, IconShare, IconWhatsApp } from '../components/Icons.jsx';
import { MetroLoader } from '../components/MetroLoader.jsx';
import { StatusChip } from '../components/StatusChip.jsx';
import { Toast } from '../components/Toast.jsx';
import { formatDateShort, formatINR } from '../lib/format.js';
import { buildWhatsAppUrl, sharePatronLink } from '../lib/share.js';

export function S17ClientsList() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [q, setQ] = useState('');
  const [anonFilter, setAnonFilter] = useState('exclude');
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [toast, setToast] = useState(null);

  const { data: clients = [], isLoading } = useQuery({
    queryKey: [...queryKeys.clients(q), anonFilter],
    queryFn: () =>
      apiFetch(
        `/api/clients?q=${encodeURIComponent(q)}&include_anonymised=${anonFilter !== 'exclude'}`,
      ),
  });

  const visibleClients =
    anonFilter === 'only' ? clients.filter((c) => Boolean(c.anonymised_at)) : clients;

  const addMut = useMutation({
    mutationFn: () =>
      apiFetch('/api/clients', {
        method: 'POST',
        body: { client_name: name, phone_no: phone || null, address: address || null },
      }),
    onSuccess: async (res) => {
      setAddOpen(false);
      setName('');
      setPhone('');
      setAddress('');
      await invalidatePrefixes(queryClient, [['clients'], ['home']]);
      navigate(`/clients/${res.client_id}`);
    },
    onError: (err) => setToast({ message: err?.detail || 'Could not add customer.' }),
  });

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader
        title="Clients"
        backTo="/"
        showHome
        rightExtra={
          <button
            type="button"
            className="metro-btn metro-btn-primary"
            onClick={() => setAddOpen(true)}
          >
            <IconPlus /> Add
          </button>
        }
      />

      <div className="stack-md">
        <input
          className="metro-input"
          placeholder="Search name or phone…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <div className="row-wrap">
          {[
            ['exclude', 'Active only'],
            ['include', 'Include anonymised'],
            ['only', 'Anonymised only'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`metro-btn ${anonFilter === key ? 'metro-btn-primary' : ''}`}
              onClick={() => setAnonFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
        {isLoading && <MetroLoader />}
        <div className="stack-sm">
          {visibleClients.map((c) => (
            <button
              key={c.client_id}
              type="button"
              className="metro-surface row-between"
              style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
              onClick={() => navigate(`/clients/${c.client_id}`)}
            >
              <div>
                <strong>{c.client_name}</strong>
                {c.phone_no && <div className="metro-helper">{c.phone_no}</div>}
              </div>
              <div style={{ textAlign: 'right' }}>
                {c.anonymised_at && (
                  <span className="metro-chip" style={{ background: 'var(--tile-neutral)' }}>
                    Anonymised
                  </span>
                )}
                {c.total_due > 0 && (
                  <span className="metro-chip" style={{ background: 'var(--tile-due-today)' }}>
                    {formatINR(c.total_due)} due
                  </span>
                )}
                {c.credit > 0 && (
                  <span className="metro-chip" style={{ background: 'var(--tile-success)', marginLeft: 4 }}>
                    {formatINR(c.credit)} credit
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      </div>

      <ConfirmDialog
        open={addOpen}
        title="Add customer"
        confirmLabel="Save"
        confirmDisabled={!name.trim()}
        onConfirm={() => addMut.mutate()}
        onCancel={() => setAddOpen(false)}
      >
        <div className="stack-sm">
          <input className="metro-input" placeholder="Name *" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="metro-input" placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <input className="metro-input" placeholder="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
          {name.trim() && !phone.trim() && !address.trim() && (
            <div className="metro-banner metro-banner-warn" style={{ margin: 0 }}>
              Name-only profile: no phone or address entered.
            </div>
          )}
        </div>
      </ConfirmDialog>

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

export function S17ClientDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [rotateOpen, setRotateOpen] = useState(false);
  const [anonOpen, setAnonOpen] = useState(false);
  const [toast, setToast] = useState(null);

  const { data: auth } = useQuery({
    queryKey: queryKeys.authStatus,
    queryFn: () => apiFetch('/api/auth/status'),
  });
  const patronBaseUrl = auth?.patron_base_url || '';

  const { data: client, isLoading } = useQuery({
    queryKey: queryKeys.client(id),
    queryFn: () => apiFetch(`/api/clients/${id}`),
  });

  const rotateMut = useMutation({
    mutationFn: () => apiFetch(`/api/clients/${id}/rotate-token`, { method: 'POST' }),
    onSuccess: async () => {
      setRotateOpen(false);
      await invalidatePrefixes(queryClient, [['clients'], ['client', Number(id)]]);
      setToast({ message: 'New customer link created.' });
    },
    onError: (err) => {
      setRotateOpen(false);
      setToast({ message: err?.detail || 'Could not rotate link.' });
    },
  });

  const anonMut = useMutation({
    mutationFn: () => apiFetch(`/api/clients/${id}/anonymise`, { method: 'POST' }),
    onSuccess: async () => {
      setAnonOpen(false);
      await invalidatePrefixes(queryClient, [
        ['clients'],
        ['client', Number(id)],
        ['orders'],
        ['advanced', 'changeLog'],
      ]);
      setToast({ message: 'Customer archived.' });
    },
    onError: (err) => {
      setAnonOpen(false);
      setToast({ message: err?.detail || 'Could not archive customer.' });
    },
  });

  if (isLoading || !client) {
    return (
      <div className="app-shell">
        <AppHeader title="Client" backTo="/clients" showHome />
        <MetroLoader />
      </div>
    );
  }

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader title={client.client_name} backTo="/clients" showHome />

      <div className="stack-md">
        <div className="metro-surface stack-sm">
          {client.phone_no && <div>Phone: <strong>{client.phone_no}</strong></div>}
          {client.address && <div className="metro-helper">{client.address}</div>}
          {client.notes && <div className="metro-helper">{client.notes}</div>}
          <div className="metro-grid-2" style={{ marginTop: 8 }}>
            <div>
              <div className="metro-label">Total due</div>
              <strong>{formatINR(client.total_due)}</strong>
            </div>
            <div>
              <div className="metro-label">Credit</div>
              <strong>{formatINR(client.credit)}</strong>
            </div>
          </div>
        </div>

        <div className="row-wrap">
          {client.public_token && (
            <>
              <button
                type="button"
                className="metro-btn"
                onClick={async () => {
                  const res = await sharePatronLink({
                    token: client.public_token,
                    clientName: client.client_name,
                    baseUrl: patronBaseUrl,
                  });
                  setToast({ message: res === 'copied' ? 'Customer link copied.' : 'Share sheet opened.' });
                }}
              >
                <IconShare /> Share link
              </button>
              <a
                className="metro-btn metro-btn-success"
                href={buildWhatsAppUrl({
                  phone: client.phone_no,
                  token: client.public_token,
                  clientName: client.client_name,
                  baseUrl: patronBaseUrl,
                })}
                target="_blank"
                rel="noopener noreferrer"
              >
                <IconWhatsApp /> WhatsApp
              </a>
            </>
          )}
          <button type="button" className="metro-btn" onClick={() => setRotateOpen(true)}>
            Rotate link
          </button>
          {!client.anonymised_at && (
            <button type="button" className="metro-btn metro-btn-danger" onClick={() => setAnonOpen(true)}>
              Archive
            </button>
          )}
        </div>

        <div className="stack-sm">
          <div className="metro-label">Orders</div>
          {(client.orders || []).map((o) => (
            <button
              key={o.order_id}
              type="button"
              className="metro-surface row-between"
              style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
              onClick={() => navigate(`/orders/${o.order_code || o.order_id}`)}
            >
              <div>
                <strong>Order {o.order_code || `#${o.order_id}`}</strong>
                <div className="metro-helper">
                  {formatDateShort(o.order_date)} · {o.garment_count} garments
                </div>
              </div>
              <StatusChip status={o.status} />
            </button>
          ))}
        </div>
      </div>

      <ConfirmDialog
        open={rotateOpen}
        title="Rotate link?"
        message={`Create a new link for ${client.client_name}? Their old WhatsApp link will stop working right away.`}
        confirmLabel="Create new link"
        onConfirm={() => rotateMut.mutate()}
        onCancel={() => setRotateOpen(false)}
      />

      <ConfirmDialog
        open={anonOpen}
        title="Archive customer?"
        message={`Remove ${client.client_name}'s name, phone, and address? Past payment totals will stay so your books remain accurate. Type ARCHIVE to confirm.`}
        confirmLabel="Archive"
        danger
        requireTextMatch="ARCHIVE"
        onConfirm={() => anonMut.mutate()}
        onCancel={() => setAnonOpen(false)}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
