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
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ detail: 'Method not allowed' });
  }
  if (!isAuthorized(req)) {
    return res.status(401).json({ detail: 'Unauthorized' });
  }

  const db = getPool();

  if (req.method === 'GET') {
    try {
      const [{ rows: sizeRows }, { rows: clientRows }] = await Promise.all([
        db.query(`
          SELECT
            pg_database_size(current_database())::bigint AS db_bytes,
            COALESCE(pg_total_relation_size(to_regclass('public.patron_mirror')), 0)::bigint AS table_bytes
        `),
        db.query(`
          SELECT
            client_id,
            token,
            payload->>'client_name' AS client_name,
            COALESCE(jsonb_array_length(payload->'orders'), 0)::int AS order_count,
            COALESCE((payload->>'total_due')::numeric, 0)::float8 AS total_due,
            pg_column_size(payload)::int AS payload_bytes,
            updated_at
          FROM patron_mirror
          ORDER BY order_count DESC, updated_at DESC, client_id ASC
        `),
      ]);
      const sz = sizeRows[0] || {};
      const clients = clientRows.map((r) => ({
        client_id: Number(r.client_id),
        token: r.token,
        client_name: r.client_name || 'Unknown',
        order_count: Number(r.order_count || 0),
        total_due: Number(r.total_due || 0),
        payload_bytes: Number(r.payload_bytes || 0),
        updated_at: r.updated_at,
      }));
      const totalOrders = clients.reduce((sum, c) => sum + c.order_count, 0);
      return res.status(200).json({
        ok: true,
        db_bytes: Number(sz.db_bytes || 0),
        table_bytes: Number(sz.table_bytes || 0),
        quota_bytes: 1024 * 1024 * 1024,
        token_count: clients.length,
        total_orders: totalOrders,
        clients,
      });
    } catch (err) {
      console.error('patron status error', err);
      return res.status(500).json({ detail: 'Could not query Neon status' });
    }
  }

  const body = req.body || {};

  if (body.revoke_client_id) {
    const r = await db.query('DELETE FROM patron_mirror WHERE client_id = $1', [Number(body.revoke_client_id)]);
    return res.status(200).json({ ok: true, revoked_client_id: Number(body.revoke_client_id), deleted: r.rowCount || 0 });
  }

  if (body.prune_empty) {
    const r = await db.query("DELETE FROM patron_mirror WHERE COALESCE(jsonb_array_length(payload->'orders'), 0) = 0");
    return res.status(200).json({ ok: true, deleted: r.rowCount || 0 });
  }

  if (body.purge_all) {
    const countRes = await db.query('SELECT COUNT(*)::int AS c FROM patron_mirror');
    await db.query('TRUNCATE TABLE patron_mirror');
    return res.status(200).json({ ok: true, deleted: countRes.rows[0]?.c || 0 });
  }

  if (body.vacuum) {
    await db.query('VACUUM FULL patron_mirror');
    return res.status(200).json({ ok: true });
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
