import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { verifyUnsubscribe, setEmailPreference } from '../services/emailPreferences.service.js'

// Unsubscribe links from optional emails (services/emailPreferences.service.js). No sign in: the
// link's signature is the proof. POST only, so a mail scanner that opens every link in an email
// cannot unsubscribe anyone by accident; the page at /unsubscribe sends the POST when the person
// clicks, and mail apps send it themselves for their one-click Unsubscribe button (RFC 8058).
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false })

export const emailRouter = Router()

function handler(on) {
  return async (req, res, next) => {
    try {
      const { u, k, t } = req.query
      if (!verifyUnsubscribe(u, k, t)) return res.status(400).json({ error: 'This link is not valid. You can change your email settings in Pulse.' })
      const found = await setEmailPreference(u, k, on)
      if (!found) return res.status(404).json({ error: 'This account no longer exists.' })
      res.json({ ok: true, kind: k, subscribed: on })
    } catch (err) {
      next(err)
    }
  }
}

emailRouter.post('/unsubscribe', limiter, handler(false))
emailRouter.post('/resubscribe', limiter, handler(true))
