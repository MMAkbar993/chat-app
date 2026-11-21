-- Error monitoring (services/errorMonitor.service.js): every server fault (a 500, a crash) and every
-- error in a member's browser is recorded here, grouped by fingerprint so the same error happening
-- a thousand times is one row with a count. The admin panel lists them (Errors page) and an email
-- alert goes out when a new one appears or a resolved one comes back. Safe to run on every deploy.
CREATE TABLE IF NOT EXISTS app_errors (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fingerprint  CHAR(40) NOT NULL UNIQUE,          -- sha1 of where it came from + message + top of the stack
  source       VARCHAR(10) NOT NULL CHECK (source IN ('server', 'client')),
  message      TEXT NOT NULL,
  stack        TEXT,
  path         TEXT,                               -- API route (server) or page address (client)
  method       VARCHAR(10),
  last_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  user_agent   VARCHAR(400),
  context      JSONB,
  count        INTEGER NOT NULL DEFAULT 1,
  signed_in_count INTEGER NOT NULL DEFAULT 0,      -- of count, how many happened to a signed in member
  first_seen   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at  TIMESTAMPTZ,
  resolved_by  VARCHAR(255),
  alerted_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS app_errors_last_seen_idx ON app_errors (last_seen DESC);
