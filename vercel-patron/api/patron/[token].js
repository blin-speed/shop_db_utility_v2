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

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ detail: 'Method not allowed' });
  }

  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Referrer-Policy', 'no-referrer');

  const token = String(req.query.token || '').trim();
  if (token.length < 32 || !/^[a-zA-Z0-9_-]+$/.test(token)) {
    return res.status(404).json({
      code: 'NOT_FOUND',
      detail: 'This order link is no longer active. Please ask the shop for your latest link.',
    });
  }

  try {
    const { rows } = await getPool().query(
      'SELECT payload FROM patron_mirror WHERE token = $1 LIMIT 1',
      [token],
    );
    if (!rows.length) {
      return res.status(404).json({
        code: 'NOT_FOUND',
        detail: 'This order link is no longer active. Please ask the shop for your latest link.',
      });
    }
    res.setHeader('Cache-Control', 'public, max-age=60');
    return res.status(200).json(rows[0].payload);
  } catch (err) {
    console.error('patron lookup error', err);
    return res.status(500).json({ detail: 'Could not load order status.' });
  }
}
