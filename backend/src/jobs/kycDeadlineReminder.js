import { query } from '../config/database.js'
import { sendKycDeadlineReminderEmail } from '../config/email.js'

// New members have 24 hours to verify their ID (users.kyc_deadline). Two reminders:
//   1. early: once 3 hours have passed (21 hours or less left)
//   2. last:  when 3 hours or less are left
// users.kyc_deadline_reminders records which went out (0, 1 or 2). If both are due at once (an
// admin set the time to nearly up), only the last one is sent. Runs every 10 minutes from index.js.
// Members who switched off reminder emails are skipped, and so are members whose check is waiting
// for an admin to confirm it (review): they have done their part.
const EARLY_WHEN_LEFT = '21 hours'
const LAST_WHEN_LEFT = '3 hours'

export async function remindKycDeadline() {
  // Claim the rows first, so two runs never email the same person for the same reminder.
  const { rows } = await query(
    `UPDATE users u SET kyc_deadline_reminders = CASE WHEN u.kyc_deadline <= NOW() + $2::interval THEN 2 ELSE 1 END
     FROM (
       SELECT id, kyc_deadline_reminders AS before FROM users
       WHERE kyc_status NOT IN ('verified', 'review') AND kyc_deadline > NOW()
         AND blocked_at IS NULL AND email_reminders
         AND (
           (kyc_deadline_reminders < 2 AND kyc_deadline <= NOW() + $2::interval)
           OR (kyc_deadline_reminders < 1 AND kyc_deadline <= NOW() + $1::interval)
         )
       LIMIT 200
       FOR UPDATE SKIP LOCKED
     ) due
     WHERE u.id = due.id
     RETURNING u.id, u.email, u.display_name, u.full_name, u.kyc_deadline, due.before`,
    [EARLY_WHEN_LEFT, LAST_WHEN_LEFT]
  )
  for (const u of rows) {
    try {
      await sendKycDeadlineReminderEmail(u.email, u.display_name || u.full_name, u.kyc_deadline, u.id)
    } catch (err) {
      // Let a later run try again.
      await query(`UPDATE users SET kyc_deadline_reminders = $2 WHERE id = $1`, [u.id, u.before]).catch(() => {})
      console.error('Verify deadline reminder failed for', u.id, err.message)
    }
  }
  return rows.length
}
