import { openDB } from 'idb';

const DB_NAME = 'tailor_shop_drafts';
const DB_VERSION = 1;
const STORE_NAME = 'drafts';
export const ACTIVE_DRAFT_KEY = 'active_order';

function getDb() {
  return openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    },
  });
}

export async function getActiveDraft() {
  const db = await getDb();
  return (await db.get(STORE_NAME, ACTIVE_DRAFT_KEY)) || null;
}

export async function saveActiveDraft(draft) {
  const db = await getDb();
  const record = {
    ...draft,
    id: ACTIVE_DRAFT_KEY,
    updated_at: new Date().toISOString(),
  };
  await db.put(STORE_NAME, record);
  return record;
}

export async function clearActiveDraft() {
  const db = await getDb();
  await db.delete(STORE_NAME, ACTIVE_DRAFT_KEY);
}

export function createInitialDraft({ client_id = null, client_name = '', new_client = null, today = '' }) {
  const dateStr = today || new Date().toISOString().slice(0, 10);
  return {
    id: ACTIVE_DRAFT_KEY,
    client_request_id: crypto.randomUUID(),
    advance_request_id: crypto.randomUUID(),
    client_id,
    client_name: client_name || new_client?.name || '',
    new_client,
    order_date: dateStr,
    discount: 0,
    notes: '',
    advance: {
      amount: '',
      method: 'Cash',
      date: dateStr,
      notes: '',
    },
    active_index: 0,
    garments: [],
    updated_at: new Date().toISOString(),
  };
}
