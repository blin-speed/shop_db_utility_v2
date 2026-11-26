import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../api/client.js';
import { AppHeader } from '../components/AppHeader.jsx';
import { createInitialDraft, saveActiveDraft } from '../lib/draftDb.js';

export function S4NewProfile() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [dup, setDup] = useState({ phone_match: null, name_matches: [] });

  useEffect(() => {
    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    if (!cleanPhone && cleanName.length < 2) {
      setDup({ phone_match: null, name_matches: [] });
      return;
    }
    const timer = setTimeout(() => {
      apiFetch(
        `/api/clients/check?name=${encodeURIComponent(cleanName)}&phone=${encodeURIComponent(cleanPhone)}`,
      )
        .then(setDup)
        .catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [name, phone]);

  const pickExistingClient = async (c) => {
    const draft = createInitialDraft({
      client_id: c.client_id,
      client_name: c.client_name,
    });
    await saveActiveDraft(draft);
    navigate('/order/draft/garments');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    const draft = createInitialDraft({
      client_id: null,
      client_name: name.trim(),
      new_client: {
        name: name.trim(),
        phone: phone.trim(),
        address: address.trim(),
        notes: notes.trim(),
      },
    });
    await saveActiveDraft(draft);
    navigate('/order/draft/garments');
  };

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader title="New customer" backTo="/order/new" />
      <form onSubmit={handleSubmit} className="metro-surface stack-md" style={{ maxWidth: 520 }}>
        <div>
          <label className="metro-label">Name *</label>
          <input
            className="metro-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoFocus
          />
        </div>

        <div>
          <label className="metro-label">Phone</label>
          <input
            className="metro-input"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>

        {dup.phone_match && (
          <div className="metro-banner metro-banner-warn">
            <span>
              This phone number is already saved under {dup.phone_match.client_name}. You can still continue, or use their profile.
            </span>
            <button
              type="button"
              className="metro-btn"
              onClick={() => pickExistingClient(dup.phone_match)}
            >
              Use existing
            </button>
          </div>
        )}

        {!dup.phone_match && dup.name_matches?.length > 0 && (
          <div className="metro-banner metro-banner-warn">
            <span>
              {dup.name_matches[0].client_name} is already in your list. Use existing profile?
            </span>
            <button
              type="button"
              className="metro-btn"
              onClick={() => pickExistingClient(dup.name_matches[0])}
            >
              Use existing
            </button>
          </div>
        )}

        <div>
          <label className="metro-label">Address</label>
          <input
            className="metro-input"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
        </div>

        <div>
          <label className="metro-label">Notes</label>
          <textarea
            className="metro-textarea"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <button type="submit" className="metro-btn metro-btn-primary">
          Continue to garments
        </button>
      </form>
    </div>
  );
}
