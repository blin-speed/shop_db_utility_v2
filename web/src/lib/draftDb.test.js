import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearActiveDraft,
  createInitialDraft,
  getActiveDraft,
  saveActiveDraft,
} from './draftDb.js';

describe('draftDb', () => {
  beforeEach(async () => {
    await clearActiveDraft();
  });

  it('creates, persists, and clears active_order draft with stable request IDs', async () => {
    expect(await getActiveDraft()).toBeNull();

    const initial = createInitialDraft({
      client_id: 1,
      client_name: 'Mrs. Sharma',
      today: '2026-11-26',
    });
    expect(initial.client_request_id).toBeTruthy();
    expect(initial.advance_request_id).toBeTruthy();

    await saveActiveDraft(initial);
    const loaded = await getActiveDraft();
    expect(loaded.client_name).toBe('Mrs. Sharma');
    expect(loaded.client_request_id).toBe(initial.client_request_id);

    await clearActiveDraft();
    expect(await getActiveDraft()).toBeNull();
  });
});
