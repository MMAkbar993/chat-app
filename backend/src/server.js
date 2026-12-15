import express from 'express'
import { clearProfilesAfterWrite } from './services/publicProfile.service.js'
import helmet from 'helmet'
import { uploadsGuard, uploadStaticHeaders } from './middleware/uploadsGuard.js'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import path from 'path'
import { fileURLToPath } from 'url'
import { config } from './config/env.js'
import { isAllowedOrigin } from './utils/allowedOrigin.js'
import { authRouter } from './routes/auth.routes.js'
import { paymentRouter } from './routes/payment.routes.js'
import { kycRouter } from './routes/kyc.routes.js'
import { conversationRouter } from './routes/conversation.routes.js'
import { messageRouter } from './routes/message.routes.js'
import { supportRouter } from './routes/support.routes.js'
import { contactRouter } from './routes/contact.routes.js'
import { groupRouter } from './routes/group.routes.js'
import { callRouter } from './routes/call.routes.js'
import { userRouter } from './routes/user.routes.js'
import { socialRouter } from './routes/social.routes.js'
import { calendarRouter } from './routes/calendar.routes.js'
import { uploadRouter } from './routes/upload.routes.js'
import { adsRouter } from './routes/ads.routes.js'
import { businessRouter } from './routes/business.routes.js'
import { adminRouter } from './routes/admin.routes.js'
import { ogRouter } from './routes/og.routes.js'
import { linkPreviewRouter } from './routes/linkPreview.routes.js'
import { giveawayRouter } from './routes/giveaway.routes.js'
import { errorHandler } from './middleware/errorHandler.js'
import { errorsRouter } from './routes/errors.routes.js'
import { emailRouter } from './routes/email.routes.js'
import { healthCheck } from './services/errorMonitor.service.js'
import { apiLimiter } from './middleware/rateLimit.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export function createApp() {
  const app = express()

  // Production runs behind Nginx — without this, express-rate-limit (and anything else keyed on
  // req.ip) sees Nginx's own IP for every request instead of the real client, either rate-limiting
  // everyone as one bucket or not working at all.
  app.set('trust proxy', 1)

  // crossOriginOpenerPolicy disabled: the OAuth connect/callback routes (calendar, social) are
  // opened as popups from the main app and need window.opener to postMessage results back and
  // self-close. Helmet's default "same-origin" COOP severs that link the moment the popup
  // navigates here, since the parent SPA (served statically by Nginx) has no COOP header at all —
  // the mismatch breaks both the popup's own window.close() and postMessage to the opener.
  app.use(helmet({ crossOriginOpenerPolicy: false }))

  // Strict origin whitelist (config.corsOrigins, from CORS_ORIGINS/FRONTEND_URL) instead of a
  // wildcard — required since credentials:true is set (browsers refuse `*` + credentials
  // together anyway, but an unbounded reflect-any-origin function would be just as unsafe for a
  // credentialed, cookie/token-bearing API). Requests with no Origin header (server-to-server
  // webhooks, curl, mobile clients) skip the check entirely — Origin is a browser-only header.
  //
  // The same address Pulse is served on is always allowed (utils/allowedOrigin.js).
  // A refused request gets a short 403 (logged once per origin), not a 500 with a stack trace.
  const refusedOrigins = new Set()
  app.use((req, res, next) => {
    const origin = req.headers.origin
    if (isAllowedOrigin(origin, req)) return next()
    if (!refusedOrigins.has(origin) && refusedOrigins.size < 50) {
      refusedOrigins.add(origin)
      console.warn(`CORS: refused requests from ${origin} (add it to CORS_ORIGINS if it should be allowed)`)
    }
    res.status(403).json({ error: 'Not allowed from this address' })
  })
  app.use(cors({
    origin: true, // reached only for allowed origins (above), so the origin is reflected back
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }))
  app.use(cookieParser())

  // Baseline abuse/cost protection on every API request; sensitive routes (auth, password reset,
  // admin) additionally stack a tighter route-specific limiter on top (see rateLimit.js).
  app.use('/api', apiLimiter)
  app.use('/u', apiLimiter)
  app.use('/connect', apiLimiter)
  app.use('/uploads', apiLimiter)

  app.use('/api/payment/webhook', express.raw({ type: 'application/json' }))
  app.use('/api/kyc/webhook', express.raw({ type: 'application/json' }))

  app.use(express.json())

  // Every API answer is private to the person asking unless a route says otherwise (the public
  // profile does). no-store keeps it out of every cache, shared or not, so a CDN or proxy put
  // in front later can never hand one member's data to another.
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    next()
  })

  // Requests that can change what a public profile shows clear the profile cache when they
  // succeed (services/publicProfile.service.js). Social sign-in callbacks and the ID check's
  // status poll write on a GET, hence everyMethod.
  app.use('/api/users', clearProfilesAfterWrite())
  app.use('/api/businesses', clearProfilesAfterWrite())
  app.use('/api/admin', clearProfilesAfterWrite())
  app.use('/api/social', clearProfilesAfterWrite({ everyMethod: true }))
  app.use('/api/kyc', clearProfilesAfterWrite({ everyMethod: true }))

  // Uploaded files. The guard decides who may read each file — avatars and ad creative are
  // public, message attachments require a signed-in participant of that conversation — and
  // only then does express.static get to serve it.
  // cacheControl: false leaves the Cache-Control the guard chose for the file's class.
  app.use('/uploads', uploadsGuard, express.static(path.join(__dirname, '../uploads'), { cacheControl: false, setHeaders: uploadStaticHeaders }))

  // Static assets referenced by server-rendered pages (e.g. the OAuth popup close/notify script —
  // it has to be an external file, not inline, since the CSP's script-src 'self' blocks inline
  // <script> tags and inline event-handler attributes entirely, with no exception carved out here).
  // Mounted under /api/ specifically — that's the one prefix Nginx is already configured to proxy
  // to this server; a new top-level path like /static wouldn't reach Express in production at all,
  // Nginx would just serve the SPA's index.html for it instead (see DEPLOY.md's proxied paths).
  app.use('/api/static', express.static(path.join(__dirname, '../public')))

  // Public profile page HTML with per-user Open Graph tags, for link-preview scrapers
  // (Telegram/Discord/WhatsApp/etc read raw HTML, not the SPA's JS bundle). Nginx proxies /u/
  // here in production instead of serving the static SPA index.html directly — see DEPLOY.md.
  app.use('/u', ogRouter)

  app.use('/api/auth', authRouter)
  app.use('/api/payment', paymentRouter)
  app.use('/api/kyc', kycRouter)
  app.use('/api/conversations', conversationRouter)
  app.use('/api/conversations', messageRouter)
  app.use('/api/contacts', contactRouter)
  app.use('/api/groups', groupRouter)
  app.use('/api/calls', callRouter)
  app.use('/api/users', userRouter)
  app.use('/api/social', socialRouter)
  app.use('/api/calendar', calendarRouter)
  // OAuth providers redirect to /connect/{platform}/callback (configured in .env redirect URIs)
  app.use('/connect', socialRouter)
  app.use('/api/upload', uploadRouter)
  app.use('/api/ads', adsRouter)
  app.use('/api/businesses', businessRouter)
  app.use('/api/admin', adminRouter)
  app.use('/api/link-preview', linkPreviewRouter)
  app.use('/api/support', supportRouter)
  app.use('/api/giveaway', giveawayRouter)
  // Error monitoring: browser error reports, and a health check for an outside uptime monitor.
  app.use('/api/errors', errorsRouter)
  // Unsubscribe links in optional emails.
  app.use('/api/email', emailRouter)
  app.get('/api/health', healthCheck)

  app.use(errorHandler)

  return app
}
