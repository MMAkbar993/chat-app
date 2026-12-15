-- Verify within 24 hours: a new member can look around Pulse before the ID check, and has until
-- kyc_deadline to finish it. Until then they cannot message, call, join groups or post
-- (middleware/requireVerified.js). After it, the app keeps them on the verify screen.
--
-- Existing accounts get NULL here. Their 24 hours start the next time they sign in or open the app
-- (startKycClockIfNeeded in db/queries/users.js). The default is only set after the column exists,
-- so it applies to new sign ups only. An admin can give anyone a fresh deadline (Admin → Users).
ALTER TABLE users ADD COLUMN IF NOT EXISTS kyc_deadline TIMESTAMPTZ;
ALTER TABLE users ALTER COLUMN kyc_deadline SET DEFAULT NOW() + INTERVAL '24 hours';

-- Which deadline reminders were sent: 0 none, 1 the early one, 2 the last one
-- (jobs/kycDeadlineReminder.js).
ALTER TABLE users ADD COLUMN IF NOT EXISTS kyc_deadline_reminders SMALLINT NOT NULL DEFAULT 0;

-- Editable under Tools → System Emails.
INSERT INTO system_email_settings (email_key, subject, body_html) VALUES
(
  'kyc_deadline_reminder',
  'Verify your ID within {{hoursLeft}} to keep your {{appName}} account',
  $$
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#7c3aed">Finish your ID check</h2>
        <p>Hi {{name}}, thanks for joining {{appName}}. You have <strong>{{hoursLeft}}</strong> left to verify your ID.</p>
        <p>It takes about 2 minutes: you need your ID and a camera. Once you are verified you can message, call and join groups. If the time runs out, your account is paused until you verify.</p>
        <p style="padding:12px 0">
          <a href="{{verifyUrl}}" style="background:#7c3aed;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 24px;border-radius:10px;display:inline-block">Verify my ID</a>
        </p>
      </div>
    $$
)
ON CONFLICT (email_key) DO NOTHING;
