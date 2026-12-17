import { tidyLegalName, pickDisplayName } from '../../utils/names.js'
import { query } from '../../config/database.js'

export async function createUser({ full_name, username, country, email, primary_role, primary_role_other, phone, password_hash }) {
  const result = await query(
    `INSERT INTO users (full_name, username, country, email, primary_role, primary_role_other, phone, password_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, full_name, username, country, email, primary_role, primary_role_other, phone, subscription_status, kyc_status, kyc_deadline, is_active, created_at`,
    [full_name, username, country, email, primary_role, primary_role_other || null, phone || null, password_hash]
  )
  return result.rows[0]
}

export async function findUserByEmail(email) {
  const result = await query(
    `SELECT * FROM users WHERE email = $1`,
    [email]
  )
  return result.rows[0] || null
}

// Members who signed up before the 24 hours to verify existed have no deadline (kyc_deadline is
// NULL). Their 24 hours start the first time they come back: signing in, opening the app, or any
// signed-in request (Affiliate Roulette, 2026-12-15). Updates `user` in place and returns it.
// Only ever sets a missing deadline, so it never moves an existing one.
export async function startKycClockIfNeeded(user) {
  if (!user || user.kyc_status === 'verified' || user.kyc_deadline) return user
  const { rows } = await query(
    `UPDATE users SET kyc_deadline = NOW() + INTERVAL '24 hours', kyc_deadline_reminders = 0
     WHERE id = $1 AND kyc_deadline IS NULL AND kyc_status <> 'verified' AND is_admin = false
     RETURNING kyc_deadline`,
    [user.id]
  )
  if (rows[0]) user.kyc_deadline = rows[0].kyc_deadline
  return user
}

export async function findUserById(id) {
  const result = await query(
    `SELECT id, full_name, username, country, location, email, primary_role, primary_role_other, phone,
            stripe_customer_id, stripe_subscription_id, subscription_plan,
            subscription_status, kyc_status, kyc_session_id, kyc_deadline, is_active, created_at,
            avatar_url, display_name, bio, status, gender, website, date_of_birth,
            website_verified, website_verify_token,
            job_title, company_name, website_representation_approved, has_seen_tour, timezone, pro_ends_at, gift_pro_seen_for, blocked_at, session_version
     FROM users WHERE id = $1`,
    [id]
  )
  return result.rows[0] || null
}

export async function findUserByUsername(username) {
  const result = await query(
    `SELECT id FROM users WHERE username = $1`,
    [username]
  )
  return result.rows[0] || null
}

export async function updateStripeCustomer(userId, customerId) {
  await query(
    `UPDATE users SET stripe_customer_id = $1 WHERE id = $2`,
    [customerId, userId]
  )
}

export async function updateSubscription(userId, { subscriptionId, plan, status }) {
  await query(
    `UPDATE users SET stripe_subscription_id = $1, subscription_plan = $2, subscription_status = $3 WHERE id = $4`,
    [subscriptionId, plan, status, userId]
  )
}

export async function updateSubscriptionStatus(userId, status) {
  await query(
    `UPDATE users SET subscription_status = $1, is_active = $2 WHERE id = $3`,
    [status, status === 'active', userId]
  )
}

export async function updateKycSession(userId, sessionId) {
  await query(
    `UPDATE users SET kyc_session_id = $1 WHERE id = $2`,
    [sessionId, userId]
  )
}

// After Didit has deleted a session. Only clears it if it is still the member's current session,
// so a late purge of an old attempt never wipes a check they have since started.
export async function clearKycSession(userId, sessionId) {
  await query(
    `UPDATE users SET kyc_session_id = NULL WHERE id = $1 AND kyc_session_id = $2`,
    [userId, sessionId]
  )
}

export async function updateKycStatus(userId, status) {
  const isActive = status === 'verified'
  await query(
    `UPDATE users SET kyc_status = $1, is_active = $2 WHERE id = $3`,
    [status, isActive, userId]
  )
  // First time verified: the founder says hello (only once, see founderWelcome.service.js).
  // Imported here on demand to avoid a circular import, and never waited for.
  if (isActive) {
    import('../../services/founderWelcome.service.js')
      .then((m) => m.welcomeNewMember(userId))
      .catch((err) => console.error('founder welcome failed:', err.message))
  }
}

// Sets the verified legal name (from the ID, or from an admin on manual review), tidying an
// all-capitals name, and keeps display_name a valid rendering of it — the member's chosen format
// if it still fits, otherwise the full name. The only place full_name changes after sign-up.
export async function setVerifiedName(userId, rawName) {
  const fullName = tidyLegalName(rawName)
  if (!fullName) throw Object.assign(new Error('A legal name is required'), { status: 400 })
  const current = await query(`SELECT display_name FROM users WHERE id = $1`, [userId])
  const displayName = pickDisplayName(fullName, current.rows[0]?.display_name)
  await query(
    `UPDATE users SET full_name = $1, display_name = $2, updated_at = NOW() WHERE id = $3`,
    [fullName, displayName, userId]
  )
  return { fullName, displayName }
}

export async function incrementLoginCount(userId) {
  await query(
    `UPDATE users SET login_count = login_count + 1 WHERE id = $1`,
    [userId]
  )
}

// The member has seen the "You've been upgraded" popup for their current free Pro end date.
export async function markGiftProSeen(userId) {
  const { rows } = await query(
    `UPDATE users SET gift_pro_seen_for = pro_ends_at WHERE id = $1 RETURNING gift_pro_seen_for`,
    [userId]
  )
  return rows[0]?.gift_pro_seen_for || null
}

export async function markTourSeen(userId) {
  await query(
    `UPDATE users SET has_seen_tour = true WHERE id = $1`,
    [userId]
  )
}

export async function findUserByStripeCustomer(customerId) {
  const result = await query(
    `SELECT * FROM users WHERE stripe_customer_id = $1`,
    [customerId]
  )
  return result.rows[0] || null
}
