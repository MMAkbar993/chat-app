import { getCallHistory, createCall, updateCallStatus, getCallById, getMonthlyCallSecondsUsed, finishCall, isInCall } from '../db/queries/calls.js'
import { isProUser, FREE_CALL_SECONDS_PER_MONTH } from '../utils/plan.js'
import { isParticipant } from '../db/queries/conversations.js'

export async function getCallUsage(req, res, next) {
  try {
    const isPro = isProUser(req.user)
    if (isPro) {
      return res.json({ isPro, usedSeconds: 0, limitSeconds: null, remainingSeconds: null })
    }
    const usedSeconds = await getMonthlyCallSecondsUsed(req.user.id)
    const remainingSeconds = Math.max(0, FREE_CALL_SECONDS_PER_MONTH - usedSeconds)
    res.json({ isPro, usedSeconds, limitSeconds: FREE_CALL_SECONDS_PER_MONTH, remainingSeconds })
  } catch (err) {
    next(err)
  }
}

export async function listCalls(req, res, next) {
  try {
    const calls = await getCallHistory(req.user.id)
    res.json({ calls })
  } catch (err) {
    next(err)
  }
}

export async function initiateCall(req, res, next) {
  try {
    const { calleeId, callType } = req.body
    let { conversationId } = req.body
    if (!calleeId || !callType) return res.status(400).json({ error: 'calleeId and callType required' })
    if (calleeId === req.user.id) return res.status(400).json({ error: 'You cannot call yourself' })
    // Same rules as starting a call over the socket: the free monthly limit, and a conversation is
    // only recorded if both people are in it.
    if (!isProUser(req.user) && (await getMonthlyCallSecondsUsed(req.user.id)) >= FREE_CALL_SECONDS_PER_MONTH) {
      return res.status(403).json({ error: 'You have used your free call minutes for this month.', reason: 'limit_reached' })
    }
    if (conversationId && !((await isParticipant(conversationId, req.user.id)) && (await isParticipant(conversationId, calleeId)))) {
      conversationId = null
    }
    const call = await createCall({ callerId: req.user.id, calleeId, conversationId, callType })
    res.status(201).json({ call })
  } catch (err) {
    next(err)
  }
}

// Ends a call. Only someone in the call may, and its length is measured by the server (answered
// to now): a length sent by the browser is ignored, or a free member could report every call as
// 0 seconds and never reach the monthly limit.
export async function endCall(req, res, next) {
  try {
    const existing = await getCallById(req.params.id)
    if (!existing || !(await isInCall(existing, req.user.id))) return res.status(404).json({ error: 'Call not found' })
    const asked = req.body?.status
    const status = existing.answered_at ? 'answered' : (['missed', 'declined'].includes(asked) ? asked : existing.status)
    const call = (await finishCall(existing.id, status)) || existing
    res.json({ call })
  } catch (err) {
    next(err)
  }
}
