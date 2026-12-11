// Anything that reaches another member (messages, calls, groups, invites, meetings, business
// pages) needs a verified ID. Checked here on the server: the app hiding a button is only a
// courtesy. Members inside their 24 hours (users.kyc_deadline) can still look around; the app turns
// the 'verify_first' code into a "verify your ID first" prompt (frontend api/client.js).
export const VERIFY_FIRST = { error: 'Please verify your ID first. It takes about 2 minutes.', code: 'verify_first' }

export function requireVerified(req, res, next) {
  if (req.user?.kyc_status === 'verified') return next()
  return res.status(403).json(VERIFY_FIRST)
}
