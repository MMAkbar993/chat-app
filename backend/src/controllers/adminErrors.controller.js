// Admin panel → Errors: the errors recorded by services/errorMonitor.service.js.
import { query } from '../config/database.js'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const LIMIT = 30

export async function adminListErrors(req, res, next) {
  try {
    const status = req.query.status === 'resolved' ? 'resolved' : 'open'
    const source = ['server', 'client'].includes(req.query.source) ? req.query.source : null
    const page = Math.max(1, Math.min(1000, parseInt(req.query.page, 10) || 1))
    const params = []
    const where = [status === 'open' ? 'e.resolved_at IS NULL' : 'e.resolved_at IS NOT NULL']
    if (source) { params.push(source); where.push(`e.source = $${params.length}`) }
    params.push(LIMIT, (page - 1) * LIMIT)
    const { rows } = await query(
      `SELECT e.id, e.source, e.message, e.stack, e.path, e.method, e.user_agent, e.context, e.count,
              e.signed_in_count, e.first_seen, e.last_seen, e.resolved_at, e.resolved_by,
              u.username AS last_username, COUNT(*) OVER()::int AS total
       FROM app_errors e LEFT JOIN users u ON u.id = e.last_user_id
       WHERE ${where.join(' AND ')}
       ORDER BY e.last_seen DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    )
    const { rows: [counts] } = await query(
      `SELECT COUNT(*) FILTER (WHERE resolved_at IS NULL)::int AS open,
              COUNT(*) FILTER (WHERE resolved_at IS NULL AND last_seen > NOW() - INTERVAL '24 hours')::int AS open_today
       FROM app_errors`
    )
    res.json({ errors: rows.map(({ total: _t, ...r }) => r), total: rows[0]?.total || 0, counts })
  } catch (err) { next(err) }
}

// Resolved (fixed), or back to open. A resolved error that happens again opens itself and alerts.
export async function adminResolveError(req, res, next) {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Not found' })
    const resolved = req.body?.resolved !== false
    const { rows: [row] } = await query(
      `UPDATE app_errors SET resolved_at = ${resolved ? 'NOW()' : 'NULL'}, resolved_by = $2 WHERE id = $1
       RETURNING id, resolved_at`,
      [req.params.id, resolved ? req.admin.email : null]
    )
    if (!row) return res.status(404).json({ error: 'Not found' })
    res.json({ error: row })
  } catch (err) { next(err) }
}

export async function adminResolveAllErrors(req, res, next) {
  try {
    const { rowCount } = await query(
      'UPDATE app_errors SET resolved_at = NOW(), resolved_by = $1 WHERE resolved_at IS NULL', [req.admin.email]
    )
    res.json({ resolved: rowCount })
  } catch (err) { next(err) }
}
