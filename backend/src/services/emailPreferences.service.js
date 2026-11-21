// Which optional emails a member gets, and the unsubscribe links in them.
//
// An unsubscribe link has to work without signing in, so it carries the member's id, the kind of
// email and a signature (HMAC with the server secret) over both. The signature cannot be made
// without the secret, and only switches that one kind of email off (or back on) for that one
// member. It does not expire: an old email's link should still work.
import { createHmac, timingSafeEqual } from 'crypto'
import { query } from '../config/database.js'
import { config } from '../config/env.js'

// kind → users column
export const EMAIL_KINDS = {
  unread: 'email_unread',
  reminders: 'email_reminders',
}

export const EMAIL_KIND_LABELS = {
  unread: 'unread message reminders',
  reminders: 'account reminders',
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function sign(userId, kind) {
  return createHmac('sha256', config.jwtSecret).update(`unsubscribe:${userId}:${kind}`).digest('base64url').slice(0, 32)
}

export function verifyUnsubscribe(userId, kind, token) {
  if (!UUID_RE.test(String(userId || '')) || !EMAIL_KINDS[kind] || typeof token !== 'string') return false
  const a = Buffer.from(sign(userId, kind))
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

function params(userId, kind) {
  return `u=${encodeURIComponent(userId)}&k=${kind}&t=${sign(userId, kind)}`
}

// The page a person sees when they click the link in the email.
export function unsubscribePageUrl(userId, kind) {
  return `${config.frontendUrl}/unsubscribe?${params(userId, kind)}`
}

// For the List-Unsubscribe header: mail apps (Gmail, Outlook, Apple Mail) POST here when someone
// presses their own Unsubscribe button, with no page in between (RFC 8058).
export function oneClickUrl(userId, kind) {
  return `${config.frontendUrl}/api/email/unsubscribe?${params(userId, kind)}`
}

export async function setEmailPreference(userId, kind, on) {
  const column = EMAIL_KINDS[kind]
  if (!column) throw new Error(`Unknown email kind ${kind}`)
  const { rowCount } = await query(`UPDATE users SET ${column} = $2 WHERE id = $1`, [userId, Boolean(on)])
  return rowCount > 0
}

export async function getEmailPreferences(userId) {
  const { rows: [r] } = await query('SELECT email_unread, email_reminders FROM users WHERE id = $1', [userId])
  return r ? { unread: r.email_unread, reminders: r.email_reminders } : null
}
