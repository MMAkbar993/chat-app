import { getAccessToken } from '../api/client'

// Sends errors that happen in the member's browser to the server (POST /api/errors), where they
// show in the admin panel under Errors and alert by email when new. Only in the live build: in
// development the console is enough. Each error is sent at most 3 times per visit and 20 errors
// in all, so a loop cannot flood the server. Failed API calls are not sent: the server records
// its own faults, and a dropped connection is not a bug.

const MAX_SAME = 3
const MAX_TOTAL = 20
const sentCounts = new Map()
let sentTotal = 0

export function reportError(error, { kind = 'error', componentStack } = {}) {
  if (!import.meta.env.PROD) return
  if (error?.isAxiosError) return
  const message = String(error?.message || error || 'Unknown error').slice(0, 1000)
  const key = `${kind}|${message}`
  const n = sentCounts.get(key) || 0
  if (n >= MAX_SAME || sentTotal >= MAX_TOTAL) return
  sentCounts.set(key, n + 1)
  sentTotal++
  const token = getAccessToken()
  fetch('/api/errors', {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({
      kind,
      message,
      stack: error?.stack ? String(error.stack).slice(0, 8000) : undefined,
      componentStack: componentStack ? String(componentStack).slice(0, 3000) : undefined,
      url: window.location.href.split(/[?#]/)[0],
    }),
  }).catch(() => { /* reporting must never cause another error */ })
}

// A new deploy replaces the app's files; a tab opened before it can fail to load a page's code.
// That is not a bug: reload once to pick up the new version.
export function isStaleBuildError(error) {
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk \S+ failed/i
    .test(String(error?.message || error || ''))
}

export function reloadOnceForNewVersion() {
  try {
    if (sessionStorage.getItem('pulse:reloadedForNewVersion')) return false
    sessionStorage.setItem('pulse:reloadedForNewVersion', '1')
  } catch { return false }
  window.location.reload()
  return true
}

let installed = false
export function installErrorReporter() {
  if (installed) return
  installed = true
  window.addEventListener('error', (e) => {
    if (!e.error && !e.message) return // a failed image or script tag, not a script error
    if (isStaleBuildError(e.error || e.message) && reloadOnceForNewVersion()) return
    reportError(e.error || { message: e.message }, { kind: 'error' })
  })
  window.addEventListener('unhandledrejection', (e) => {
    if (isStaleBuildError(e.reason) && reloadOnceForNewVersion()) return
    reportError(e.reason, { kind: 'promise' })
  })
}
