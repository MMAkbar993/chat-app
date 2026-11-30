-- Security audit 2026-11: call length is measured by the server, from when the call was answered
-- to when it ended, instead of being taken from the browser (which let a free member report every
-- call as 0 seconds and get around the monthly call limit). Safe to run on every deploy.
ALTER TABLE calls ADD COLUMN IF NOT EXISTS answered_at TIMESTAMPTZ;
