import crypto from 'node:crypto';
import pg from 'pg';

const { Pool } = pg;
let pool;

function getPool() {
  if (!pool) {
    const connStr = process.env.DATABASE_URL || process.env.PATRON_DATABASE_URL;
    pool = new Pool({
      connectionString: connStr,
      ssl: connStr?.includes('localhost') ? false : { rejectUnauthorized: false },
      max: 3,
    });
  }
  return pool;
}

function isAuthorized(req) {
  const expected = process.env.PATRON_SYNC_SECRET || '';
  const auth = String(req.headers.authorization || '');
  if (!expected || !auth.startsWith('Bearer ')) return false;
  const provided = auth.slice(7);
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ detail: 'Method not allowed' });
  }
  if (!isAuthorized(req)) {
    return res.status(401).json({ detail: 'Unauthorized' });
  }

  const db = getPool();
  const body = req.body || {};

  if (body.revoke_client_id) {
    await db.query('DELETE FROM patron_mirror WHERE client_id = $1', [Number(body.revoke_client_id)]);
    return res.status(200).json({ ok: true, revoked_client_id: Number(body.revoke_client_id) });
  }

  const records = Array.isArray(body.records) ? body.records : [];
  const activeTokens = Array.isArray(body.active_tokens) ? body.active_tokens : [];

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    for (const rec of records) {
      await client.query(
        `INSERT INTO patron_mirror (token, client_id, payload, updated_at)
         VALUES ($1, $2, $3::jsonb, now())
         ON CONFLICT (token) DO UPDATE
         SET client_id = EXCLUDED.client_id,
             payload = EXCLUDED.payload,
             updated_at = now()`,
        [rec.token, Number(rec.client_id), JSON.stringify(rec.payload)],
      );
    }
    if (activeTokens.length > 0) {
      await client.query('DELETE FROM patron_mirror WHERE token <> ALL($1::text[])', [activeTokens]);
    } else {
      await client.query('DELETE FROM patron_mirror');
    }
    await client.query('COMMIT');
    return res.status(200).json({ ok: true, synced: records.length });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('patron sync error', err);
    return res.status(500).json({ detail: 'Sync failed' });
  } finally {
    client.release();
  }
}
