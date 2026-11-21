import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { optionalAuthMiddleware } from '../middleware/auth.js'
import { recordError, isIgnoredClientError } from '../services/errorMonitor.service.js'

// Errors reported by members' browsers (frontend/src/utils/errorReporter.js). Anyone can send one,
// signed in or not, so it is rate limited and every field is cut to size; it only ever adds a row
// (grouped by fingerprint) and never answers with anything.
const reportLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many reports' },
})

const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : null)

export const errorsRouter = Router()

errorsRouter.post('/', reportLimiter, optionalAuthMiddleware, (req, res) => {
  const message = str(req.body?.message, 1000)
  const stack = str(req.body?.stack, 8000)
  if (message && !isIgnoredClientError(message, stack)) {
    recordError({
      source: 'client',
      message,
      stack,
      path: str(req.body?.url, 500),
      userId: req.user?.id,
      userAgent: req.headers['user-agent'],
      context: {
        kind: str(req.body?.kind, 30),
        componentStack: str(req.body?.componentStack, 3000),
      },
    })
  }
  res.status(204).end()
})
