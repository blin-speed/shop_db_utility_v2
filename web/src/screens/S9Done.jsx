import { useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client.js';
import { queryKeys } from '../api/queryKeys.js';
import { AppHeader } from '../components/AppHeader.jsx';
import { IconHome, IconPlus, IconShare, IconWhatsApp } from '../components/Icons.jsx';
import { Toast } from '../components/Toast.jsx';
import { createInitialDraft, saveActiveDraft } from '../lib/draftDb.js';
import { buildWhatsAppUrl, sharePatronLink } from '../lib/share.js';

export function S9Done() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [toast, setToast] = useState(null);

  const { data: auth } = useQuery({
    queryKey: queryKeys.authStatus,
    queryFn: () => apiFetch('/api/auth/status'),
  });

  const { data: order } = useQuery({
    queryKey: queryKeys.order(id),
    queryFn: () => apiFetch(`/api/orders/${id}`),
    enabled: !state?.public_token,
  });

  const patronBaseUrl = auth?.patron_base_url || '';

  const info = {
    order_id: state?.order_id ?? order?.order_id,
    order_code: state?.order_code ?? order?.order_code ?? id,
    client_id: state?.client_id ?? order?.client_id,
    client_name: state?.client_name ?? order?.client_name ?? '',
    public_token: state?.public_token ?? order?.client_public_token ?? '',
    phone_no: state?.phone_no ?? order?.client_phone_no ?? '',
  };

  const handleShare = async () => {
    const res = await sharePatronLink({
      token: info.public_token,
      clientName: info.client_name,
      orderId: info.order_code,
      baseUrl: patronBaseUrl,
    });
    setToast({
      message: res === 'copied' ? 'Customer link copied.' : 'Share sheet opened.',
    });
  };

  const handleNewForSame = async () => {
    if (!info.client_id) return;
    const draft = createInitialDraft({
      client_id: info.client_id,
      client_name: info.client_name,
    });
    await saveActiveDraft(draft);
    navigate('/order/draft/garments', { replace: true });
  };

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader
        title="Order saved"
        onBack={() => navigate('/', { replace: true })}
        showHome
      />

      <div className="metro-surface stack-md" style={{ maxWidth: 480 }}>
        <h2 style={{ margin: 0 }}>Order {info.order_code} saved</h2>
        {info.client_name && (
          <p className="metro-helper" style={{ margin: 0 }}>
            Customer: <strong>{info.client_name}</strong>
          </p>
        )}

        <div className="stack-sm">
          <button type="button" className="metro-btn metro-btn-primary" onClick={handleShare}>
            <IconShare /> Share link
          </button>

          <a
            className="metro-btn metro-btn-success"
            href={buildWhatsAppUrl({
              phone: info.phone_no,
              token: info.public_token,
              clientName: info.client_name,
              orderId: info.order_code,
              baseUrl: patronBaseUrl,
            })}
            target="_blank"
            rel="noopener noreferrer"
          >
            <IconWhatsApp /> Open WhatsApp
          </a>

          <button type="button" className="metro-btn" onClick={() => navigate(`/orders/${info.order_code}`, { replace: true })}>
            View order {info.order_code}
          </button>

          {info.client_id && (
            <button type="button" className="metro-btn" onClick={handleNewForSame}>
              <IconPlus /> New order for {info.client_name}
            </button>
          )}

          <button type="button" className="metro-btn" onClick={() => navigate('/', { replace: true })}>
            <IconHome /> Home
          </button>
        </div>
      </div>

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
