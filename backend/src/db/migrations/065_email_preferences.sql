-- Optional emails can be switched off (services/emailPreferences.service.js): every one carries an
-- unsubscribe link and a one-click List-Unsubscribe header, and Settings → Notifications has the
-- same switches. Security and sign-in emails (codes, password changes) are always sent.
--   email_unread    "you have an unread message" reminders
--   email_reminders account reminders: finish the ID check, free Pro ending soon
-- Safe to run on every deploy.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_unread BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_reminders BOOLEAN NOT NULL DEFAULT TRUE;
