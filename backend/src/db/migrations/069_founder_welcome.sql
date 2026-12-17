-- Founder welcome: when a new member's ID check passes, a founder (Eddie) is added to their
-- contacts and a personal hello arrives in a chat from the founder's account
-- (services/founderWelcome.service.js). Edited under Admin → Tools → Founder Welcome.
CREATE TABLE IF NOT EXISTS founder_welcome_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  -- Pulse username of the founder account. Empty means GIVEAWAY_HOST_USERNAME from the server settings.
  founder_username TEXT,
  message TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO founder_welcome_settings (id, message) VALUES (
  1,
  'Hey {{name}}! Ed here, Co-founder of Pulse & Affiliate Roulette. Thanks for joining Pulse! Just wanted to personally say hello and let you know I''m here if you need anything or have any questions about how Pulse works. Feel free to reach out anytime!'
) ON CONFLICT (id) DO NOTHING;

-- When the member was welcomed, so it only ever happens once. Members who were already verified
-- before this feature are marked as welcomed the first time this runs (and only then: migrations
-- run again on every deploy), so nobody gets a surprise hello months after joining.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'founder_welcomed_at'
  ) THEN
    ALTER TABLE users ADD COLUMN founder_welcomed_at TIMESTAMPTZ;
    UPDATE users SET founder_welcomed_at = NOW() WHERE kyc_status = 'verified';
  END IF;
END $$;
