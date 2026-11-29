-- Minimal Cloud Patron Mirror Schema (for Neon / Supabase Postgres)
-- Stores ONLY sanitized get_patron_view() JSON snapshots (zero PII, zero sequential order IDs).

CREATE TABLE IF NOT EXISTS patron_mirror (
  token       TEXT PRIMARY KEY CHECK (length(token) >= 32),
  client_id   BIGINT NOT NULL,
  payload     JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS patron_mirror_client_idx ON patron_mirror (client_id);
