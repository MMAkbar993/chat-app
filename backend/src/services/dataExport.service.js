// "Download my data" (Settings): everything Pulse holds about a member, as one JSON file, for the
// right of access and data portability (UK and EU GDPR, articles 15 and 20).
//
// Included: their profile, their chats and the messages they sent, reactions, contacts, blocks,
// calls, notifications, linked accounts, websites, businesses, payments, invitations, reports and
// feedback they sent, calendar connection, giveaway prizes, email settings and ID check status.
// Left out on purpose:
//   - secrets: password hash, two factor secret, access and refresh tokens, verification codes
//   - other people's personal data: messages other people sent, and reports made about this
//     member (they would identify who reported them)
//   - ID documents and selfies: Pulse does not keep them after the check (see the privacy policy)
import { query } from '../config/database.js'

const rows = async (sql, params) => (await query(sql, params)).rows

export async function buildDataExport(userId) {
  const [profile] = await rows(
    `SELECT id, username, full_name, display_name, email, phone, country, location, gender, date_of_birth,
            bio, status, website, job_title, company_name, primary_role, primary_role_other, avatar_url,
            timezone, created_at, updated_at, last_seen_at, login_count, kyc_status, two_factor_enabled,
            subscription_plan, subscription_status, pro_ends_at, hide_from_search, restrict_group_add,
            website_verified, website_representation_approved, email_unread, email_reminders
     FROM users WHERE id = $1`,
    [userId]
  )
  if (!profile) return null

  const [
    chats, messagesSent, reactions, contacts, blocked, calls, notifications, social, websites,
    businesses, representation, payments, invitations, reportsMade, feedback, calendar, giveawayPrizes, failedChecks,
  ] = await Promise.all([
    rows(
      `SELECT c.id, c.type, c.name, c.description, cp.role, cp.joined_at, cp.last_read_at, cp.is_archived,
              cp.is_pinned, cp.is_favorite, cp.is_muted, cp.is_deleted,
              (SELECT array_agg(u.username ORDER BY u.username) FROM conversation_participants p2
                 JOIN users u ON u.id = p2.user_id WHERE p2.conversation_id = c.id AND p2.user_id <> $1) AS other_members
       FROM conversation_participants cp JOIN conversations c ON c.id = cp.conversation_id
       WHERE cp.user_id = $1 ORDER BY cp.joined_at`,
      [userId]
    ),
    rows(
      `SELECT id, conversation_id, message_type,
              CASE WHEN is_deleted THEN NULL ELSE content END AS content,
              CASE WHEN is_deleted THEN NULL ELSE media_url END AS media_url,
              file_name, reply_to_message_id, is_deleted, edited_at, created_at
       FROM messages WHERE sender_id = $1 ORDER BY created_at`,
      [userId]
    ),
    rows(`SELECT message_id, emoji, created_at FROM message_reactions WHERE user_id = $1 ORDER BY created_at`, [userId]),
    rows(
      `SELECT u.username, c.custom_first_name, c.custom_last_name, c.created_at
       FROM contacts c JOIN users u ON u.id = c.contact_id WHERE c.user_id = $1 ORDER BY c.created_at`,
      [userId]
    ),
    rows(
      `SELECT u.username, b.created_at FROM blocked_users b JOIN users u ON u.id = b.blocked_id
       WHERE b.blocker_id = $1 ORDER BY b.created_at`,
      [userId]
    ),
    rows(
      `SELECT c.id, c.call_type, c.status, c.started_at, c.ended_at, c.duration_seconds, c.conversation_id,
              CASE WHEN c.caller_id = $1 THEN 'outgoing' ELSE 'incoming' END AS direction,
              u.username AS other_party
       FROM calls c LEFT JOIN users u ON u.id = CASE WHEN c.caller_id = $1 THEN c.callee_id ELSE c.caller_id END
       WHERE c.caller_id = $1 OR c.callee_id = $1 ORDER BY c.started_at`,
      [userId]
    ),
    rows(`SELECT type, data, read, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at`, [userId]),
    rows(
      `SELECT platform, username, display_name, profile_url, created_at, updated_at
       FROM social_connections WHERE user_id = $1 ORDER BY created_at`,
      [userId]
    ),
    rows(
      `SELECT url, verified, verified_method, created_at, updated_at FROM verified_websites WHERE user_id = $1 ORDER BY created_at`,
      [userId]
    ),
    rows(
      `SELECT name, domain, slug, about, website_url, email, industry, headquarters, services, founded_on,
              logo_url, cover_url, show_on_profile, created_at, updated_at
       FROM businesses WHERE owner_id = $1 ORDER BY created_at`,
      [userId]
    ),
    rows(
      `SELECT website_url, status, verified_via, created_at FROM website_representation_requests
       WHERE requester_id = $1 ORDER BY created_at`,
      [userId]
    ),
    rows(`SELECT amount, currency, stripe_invoice_id AS invoice, created_at FROM payments WHERE user_id = $1 ORDER BY created_at`, [userId]),
    rows(`SELECT recipient, message, created_at FROM invitations WHERE sender_id = $1 ORDER BY created_at`, [userId]),
    rows(
      `SELECT u.username AS reported_user, r.reason, r.created_at
       FROM reports r LEFT JOIN users u ON u.id = r.reported_user_id WHERE r.reporter_id = $1 ORDER BY r.created_at`,
      [userId]
    ),
    rows(`SELECT type, message, created_at FROM feedback_reports WHERE user_id = $1 ORDER BY created_at`, [userId]),
    rows(`SELECT calendar_name, created_at FROM google_calendar_connections WHERE user_id = $1`, [userId]),
    rows(
      `SELECT w.code, p.name AS prize, w.claimed_at, w.wallet_address
       FROM giveaway_wins w JOIN giveaway_prizes p ON p.key = w.prize_key
       WHERE w.claimed_by = $1 ORDER BY w.claimed_at`,
      [userId]
    ),
    rows(`SELECT didit_status AS result, failed_at FROM kyc_failed_sessions WHERE user_id = $1 ORDER BY failed_at`, [userId]),
  ])

  return {
    about: {
      service: 'Pulse',
      exported_at: new Date().toISOString(),
      note: 'Everything Pulse holds about your account. Messages other people sent you, and reports made about you, are not included because they are other people\'s data. Pulse does not keep your ID documents or selfie after the ID check. Files you sent are listed by their address; open them while signed in to download them.',
    },
    profile,
    id_check: { status: profile.kyc_status, unsuccessful_attempts: failedChecks },
    email_settings: { unread_message_emails: profile.email_unread, reminder_emails: profile.email_reminders },
    chats,
    messages_sent: messagesSent,
    reactions,
    contacts,
    blocked_users: blocked,
    calls,
    notifications,
    linked_social_accounts: social,
    websites,
    website_representation_requests: representation,
    businesses,
    payments,
    invitations_sent: invitations,
    reports_made: reportsMade,
    feedback_sent: feedback,
    google_calendar: calendar,
    christmas_giveaway_prizes: giveawayPrizes,
  }
}
