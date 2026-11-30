import { query } from '../../config/database.js'

export async function getCallHistory(userId, limit = 50) {
  const result = await query(
    `SELECT
       c.id, c.call_type, c.status, c.started_at, c.ended_at, c.duration_seconds,
       caller.id AS caller_id, caller.full_name AS caller_name, caller.display_name AS caller_display_name, caller.avatar_url AS caller_avatar,
       callee.id AS callee_id, callee.full_name AS callee_name, callee.display_name AS callee_display_name, callee.avatar_url AS callee_avatar,
       c.conversation_id,
       conv.name AS conversation_name, conv.avatar_url AS conversation_avatar, conv.type AS conversation_type
     FROM calls c
     LEFT JOIN users caller ON caller.id = c.caller_id
     LEFT JOIN users callee ON callee.id = c.callee_id
     LEFT JOIN conversations conv ON conv.id = c.conversation_id
     WHERE c.caller_id = $1 OR c.callee_id = $1
     ORDER BY c.started_at DESC
     LIMIT $2`,
    [userId, limit]
  )
  return result.rows
}

export async function createCall({ callerId, calleeId, conversationId, callType }) {
  const result = await query(
    `INSERT INTO calls (caller_id, callee_id, conversation_id, call_type)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [callerId, calleeId, conversationId || null, callType]
  )
  return result.rows[0]
}

export async function updateCallStatus(callId, status, endedAt = null, durationSeconds = null) {
  const result = await query(
    `UPDATE calls
     SET status = $2, ended_at = COALESCE($3, ended_at), duration_seconds = COALESCE($4, duration_seconds)
     WHERE id = $1
     RETURNING *`,
    [callId, status, endedAt, durationSeconds]
  )
  return result.rows[0] || null
}

// Marks a call answered (once) and starts its clock.
export async function markCallAnswered(callId) {
  const result = await query(
    `UPDATE calls SET status = 'answered', answered_at = COALESCE(answered_at, NOW())
     WHERE id = $1 AND ended_at IS NULL RETURNING *`,
    [callId]
  )
  return result.rows[0] || null
}

// Ends a call with the length measured by the server: from answered to now, or 0 if it was never
// answered. Ending an already ended call changes nothing.
export async function finishCall(callId, status) {
  const result = await query(
    `UPDATE calls
     SET status = $2,
         ended_at = NOW(),
         duration_seconds = CASE WHEN answered_at IS NULL THEN 0
                                 ELSE GREATEST(0, EXTRACT(EPOCH FROM (NOW() - answered_at)))::int END
     WHERE id = $1 AND ended_at IS NULL
     RETURNING *`,
    [callId, status]
  )
  return result.rows[0] || null
}

// Who may act on a call: the two people in a direct call, or the members of a group call's chat.
export async function isInCall(call, userId) {
  if (!call) return false
  if (call.caller_id === userId || call.callee_id === userId) return true
  if (call.callee_id || !call.conversation_id) return false
  const { rows } = await query(
    `SELECT 1 FROM conversation_participants WHERE conversation_id = $1 AND user_id = $2`,
    [call.conversation_id, userId]
  )
  return rows.length > 0
}

export async function getMonthlyCallSecondsUsed(userId) {
  const result = await query(
    `SELECT COALESCE(SUM(duration_seconds), 0) AS seconds
     FROM calls
     WHERE (caller_id = $1 OR callee_id = $1)
       AND status = 'answered'
       AND started_at >= date_trunc('month', now())`,
    [userId]
  )
  return parseInt(result.rows[0].seconds, 10)
}

export async function getCallById(callId) {
  const result = await query(
    `SELECT * FROM calls WHERE id = $1`,
    [callId]
  )
  return result.rows[0] || null
}
