import jwt from 'jsonwebtoken'
import { config } from '../config/env.js'
import { findUserById, startKycClockIfNeeded } from '../db/queries/users.js'

// Only a real sign-in (access) token may act as the member. Every other token the server signs
// with the same secret carries a purpose (the two factor step, a password reset, an OAuth state,
// the Christmas giveaway) and must only ever work for that one step: accepting those here let the
// two factor "half step" token act as a full login, skipping the code.
export function isAccessTokenPayload(payload) {
  return Boolean(payload && typeof payload.id === 'string' && !payload.purpose && !payload.gid && !payload.sub)
}

// The account behind a valid sign-in token may still not be allowed in: blocked by an admin, or
// the session is older than the last password change (session version raised).
export function sessionStillValid(payload, user) {
  return Boolean(user) && !user.blocked_at && (payload.sv || 0) === (user.session_version || 0)
}

export async function authMiddleware(req, res, next) {
  const authHeader = req.headers['authorization']
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' })
  }
  const token = authHeader.slice(7)
  try {
    const payload = jwt.verify(token, config.jwtSecret)
    if (!isAccessTokenPayload(payload)) return res.status(401).json({ error: 'Invalid or expired token' })
    const user = await findUserById(payload.id)
    if (!user) return res.status(401).json({ error: 'User not found' })
    if (!sessionStillValid(payload, user)) return res.status(401).json({ error: 'Your session has ended. Please sign in again.' })
    req.user = await startKycClockIfNeeded(user)
    next()
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' })
  }
}

// Same identity resolution as authMiddleware, but a missing or invalid token isn't an error —
// req.user is just left unset. For routes a signed-out visitor is meant to reach too (a shared
// link's preview, which should show something before asking anyone to sign in) but that still
// want to know who's asking when there happens to be a valid session.
export async function optionalAuthMiddleware(req, res, next) {
  const authHeader = req.headers['authorization']
  if (!authHeader || !authHeader.startsWith('Bearer ')) return next()
  const token = authHeader.slice(7)
  try {
    const payload = jwt.verify(token, config.jwtSecret)
    const user = isAccessTokenPayload(payload) ? await findUserById(payload.id) : null
    if (user && sessionStillValid(payload, user)) req.user = user
  } catch {
    // Expired/invalid token on an optional-auth route — proceed as signed out rather than
    // failing a request that doesn't actually require a session.
  }
  next()
}
