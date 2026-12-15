import { config } from '../config/env.js'

// Whether a browser request (or live connection) from `origin` may use the API.
//   - No Origin header: not a browser page (webhooks, curl, the server itself): allowed.
//   - Listed in CORS_ORIGINS / FRONTEND_URL: allowed.
//   - The same address the request came in on: allowed. Pulse's pages are served by Nginx on the
//     same address as the API, so this is not cross-site at all. Without it, opening Pulse on an
//     address not spelled exactly as configured (www., http://, a second domain) had every session
//     refresh and the live connection refused. Nginx passes the visitor's Host on (DEPLOY.md).
export function isAllowedOrigin(origin, req) {
  if (!origin || config.corsOrigins.includes(origin)) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}
