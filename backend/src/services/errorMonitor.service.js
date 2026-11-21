// Error monitoring. Records every server fault (500s, crashes) and every error a member's browser
// reports, grouped by a fingerprint so one error happening many times is one entry with a count
// (admin panel → Errors). An email goes to ALERT_EMAILS (or SUPPORT_EMAIL) when an error is new,
// or comes back after it was marked resolved; at most once an hour per error and 20 emails an hour
// in all, so a bad deploy cannot flood the inbox.
//
// Nothing here may throw into the code that reported the error: if recording fails (the database
// is down, say) it is only logged.
import { createHash } from 'crypto'
import { query } from '../config/database.js'
import { sendErrorAlertEmail } from '../config/email.js'

const ALERT_EVERY_MS = 60 * 60 * 1000
const MAX_ALERTS_PER_HOUR = 20
let alertWindowStart = Date.now()
let alertsInWindow = 0

const clip = (s, n) => (s == null ? null : String(s).slice(0, n))

// Addresses without their query string or hash: those can carry tokens or codes.
export function cleanPath(p) {
  if (!p) return null
  return clip(String(p).split(/[?#]/)[0], 500)
}

// Errors from browser extensions, cross-origin scripts we cannot see into, and known harmless
// browser noise are not ours to fix.
const IGNORED_MESSAGES = [/ResizeObserver loop/i, /^Script error\.?$/i, /^Non-Error promise rejection captured/i]
const EXTENSION_STACK = /(chrome|moz|safari(-web)?)-extension:\/\//i

export function isIgnoredClientError(message, stack) {
  if (IGNORED_MESSAGES.some((re) => re.test(message || ''))) return true
  if (stack && EXTENSION_STACK.test(stack) && !/\/assets\/|\/src\//.test(stack)) return true
  return false
}

// The same error should get the same fingerprint even when ids, numbers or the build's file
// hashes in it differ.
export function fingerprintOf(source, message, stack) {
  const norm = (s) => String(s || '')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/-[A-Za-z0-9_]{8}\.js/g, '.js')          // Vite build hashes: index-D8xVCU98.js
    .replace(/\?v=[0-9a-f]+/gi, '')                    // Vite dev cache busting
    .replace(/https?:\/\/[^/\s)]+/g, '')               // which domain served it
    .replace(/\d+/g, '<n>')
  const topFrame = String(stack || '').split('\n').map((l) => l.trim()).find((l) => /^at |@/.test(l)) || ''
  return createHash('sha1').update(`${source}|${norm(message).slice(0, 300)}|${norm(topFrame)}`).digest('hex')
}

function alertBudgetLeft() {
  if (Date.now() - alertWindowStart > ALERT_EVERY_MS) { alertWindowStart = Date.now(); alertsInWindow = 0 }
  return alertsInWindow < MAX_ALERTS_PER_HOUR
}

export async function recordError({ source, message, stack, path, method, userId, userAgent, context }) {
  try {
    const msg = clip(message || 'Unknown error', 2000)
    const fp = fingerprintOf(source, msg, stack)
    const { rows: [row] } = await query(
      `WITH prev AS (SELECT resolved_at FROM app_errors WHERE fingerprint = $1)
       INSERT INTO app_errors (fingerprint, source, message, stack, path, method, last_user_id, user_agent, context, signed_in_count)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (fingerprint) DO UPDATE SET
         count = app_errors.count + 1,
         signed_in_count = app_errors.signed_in_count + EXCLUDED.signed_in_count,
         last_seen = NOW(),
         message = EXCLUDED.message,
         stack = COALESCE(EXCLUDED.stack, app_errors.stack),
         path = EXCLUDED.path,
         method = EXCLUDED.method,
         last_user_id = COALESCE(EXCLUDED.last_user_id, app_errors.last_user_id),
         user_agent = EXCLUDED.user_agent,
         context = EXCLUDED.context,
         resolved_at = NULL,
         resolved_by = NULL
       RETURNING id, count, alerted_at, (xmax = 0) AS inserted, (SELECT resolved_at FROM prev) AS was_resolved_at`,
      [fp, source, msg, clip(stack, 8000), cleanPath(path), clip(method, 10), userId || null,
        clip(userAgent, 400), context ? JSON.stringify(context) : null, userId ? 1 : 0]
    )
    const reopened = Boolean(row.was_resolved_at)
    const quiet = row.alerted_at && Date.now() - new Date(row.alerted_at).getTime() < ALERT_EVERY_MS
    if ((row.inserted || reopened) && !quiet && alertBudgetLeft()) {
      alertsInWindow++
      await query('UPDATE app_errors SET alerted_at = NOW() WHERE id = $1', [row.id])
      await sendErrorAlertEmail({ source, message: msg, path: cleanPath(path), method, count: row.count, reopened })
        .catch((err) => console.error('Error alert email failed:', err.message))
    }
    return row.id
  } catch (err) {
    console.error('Could not record an error:', err.message)
    return null
  }
}

// GET /api/health, for an outside uptime monitor: 200 when the server and the database answer.
export async function healthCheck(req, res) {
  try {
    await Promise.race([
      query('SELECT 1'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('database timeout')), 3000)),
    ])
    res.json({ status: 'ok', uptime: Math.round(process.uptime()) })
  } catch {
    res.status(503).json({ status: 'down', reason: 'database' })
  }
}
