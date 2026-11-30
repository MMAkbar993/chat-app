-- Security audit 2026-11: sessions can be ended. Every sign-in token carries the account's
-- session version (sv); raising it signs the account out everywhere. Raised when the password is
-- changed or reset (other devices are signed out) and when an admin blocks the account. Sessions
-- made before this change count as version 0, so nobody is signed out by the deploy itself.
-- Safe to run on every deploy.
ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;
