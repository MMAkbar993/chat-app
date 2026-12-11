// Where the signed-in member stands with the ID check (same rules as backend utils/kycAccess.js):
//   'verified' — full access.
//   'grace'    — not verified yet, still inside their 24 hours (user.kyc_deadline): they can look
//                around Pulse, but messaging, calls, groups and posting wait for the ID check.
//   'locked'   — not verified and the time is up (or there never was any): the verify screen only.
export function kycAccess(user, now = Date.now()) {
  if (!user) return 'locked'
  if (user.kyc_status === 'verified') return 'verified'
  return msUntilDeadline(user, now) > 0 ? 'grace' : 'locked'
}

export function msUntilDeadline(user, now = Date.now()) {
  if (!user?.kyc_deadline) return 0
  return new Date(user.kyc_deadline).getTime() - now
}

// "18 hours", "1 hour", "45 minutes", "1 minute". Rounded down, so it never shows more time than
// is left.
export function timeLeftLabel(ms) {
  const hours = Math.floor(ms / 3600000)
  if (hours >= 1) return hours === 1 ? '1 hour' : `${hours} hours`
  const minutes = Math.max(1, Math.floor(ms / 60000))
  return minutes === 1 ? '1 minute' : `${minutes} minutes`
}

// The server answers 'verify_first' when an unverified member tries something that reaches other
// members (api/client.js); this event opens the "verify your ID first" prompt
// (components/verify/VerifyFirstPrompt.jsx), wherever in the app it happened.
export const VERIFY_FIRST_EVENT = 'pulse:verify-first'

export function askToVerify() {
  window.dispatchEvent(new Event(VERIFY_FIRST_EVENT))
}
