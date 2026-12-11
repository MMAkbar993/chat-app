import nodemailer from 'nodemailer'
import { query } from './database.js'
import { config } from './env.js'
import { unsubscribePageUrl, oneClickUrl, EMAIL_KIND_LABELS } from '../services/emailPreferences.service.js'

const smtpConfigured =
  process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS

let transporter = null

if (smtpConfigured) {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  })
}

const FROM = process.env.SMTP_FROM || process.env.SMTP_USER || 'noreply@pulse.affiliateroulette.com'
const APP_NAME = process.env.APP_NAME || 'Pulse'
// SMTP_FROM is normally a bare address (e.g. "noreply@domain.com") that gets wrapped in the
// display name below — but tolerate it already being a full "Name <email>" string too, so a
// future .env edit that assumes the pre-formatted style doesn't quietly break every outgoing
// email again (this exact mistake already happened once).
const MAIL_FROM = /<.+>/.test(FROM) ? FROM : `"${APP_NAME}" <${FROM}>`
const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL || 'pulse@affiliateroulette.com'

const FEEDBACK_TYPE_LABELS = { bug: 'Bug Report', feature: 'Feature Request', other: 'Other' }

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

// Renders an admin-editable template (from system_email_settings) by substituting {{placeholders}}.
// appName/currentYear are merged into every call automatically — an admin editing a template in
// the panel has no way to know which per-function vars are wired up, so common ones (e.g. a
// "© {{currentYear}} Pulse" footer) need to just always work rather than depend on every call
// site remembering to pass them.
function render(template, vars) {
  const allVars = { appName: APP_NAME, currentYear: new Date().getFullYear(), ...vars }
  return template.replace(/\{\{(\w+)\}\}/g, (m, key) => (key in allVars ? allVars[key] : m))
}

async function getEmailSetting(emailKey) {
  const result = await query(
    `SELECT enabled, subject, body_html FROM system_email_settings WHERE email_key = $1`,
    [emailKey]
  )
  return result.rows[0] || null
}

export async function sendPasswordResetOtp(email, otp, name) {
  const setting = await getEmailSetting('password_reset_otp')
  if (setting && !setting.enabled) return

  const vars = { otp, name: escapeHtml(name || 'there') }
  const subject = setting ? render(setting.subject, vars) : 'Your password reset code'
  const html = setting ? render(setting.body_html, vars) : `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#7c3aed">Reset your password</h2>
        <p>Use the code below to reset your password. It expires in 15 minutes.</p>
        <div style="font-size:2rem;font-weight:bold;letter-spacing:0.3em;color:#7c3aed;padding:16px 0">${otp}</div>
        <p style="color:#6b7280;font-size:0.85rem">If you didn't request this, you can ignore this email.</p>
      </div>
    `

  if (!transporter) {
    console.log(`[DEV] Password reset OTP for ${email}: ${otp}`)
    return
  }
  await transporter.sendMail({ from: MAIL_FROM, to: email, subject, html })
}

export async function sendWebsiteVerifyCode(email, code, domain) {
  const setting = await getEmailSetting('website_verify_code')
  // No "disabled" escape hatch for this one, unlike the others: switching it off would leave
  // anyone verifying by email waiting for a code that never arrives, with nothing in the UI to
  // explain why. The template is editable; whether it sends is not.
  const vars = { appName: APP_NAME, domain: escapeHtml(domain), code: escapeHtml(code) }
  const subject = setting ? render(setting.subject, vars) : `Your ${APP_NAME} verification code for ${domain}`
  let html = setting ? render(setting.body_html, vars) : `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#7c3aed">Verify ${escapeHtml(domain)}</h2>
        <p>Enter this code in ${APP_NAME} to confirm you control <strong>${escapeHtml(domain)}</strong>. It expires in 15 minutes.</p>
        <div style="font-size:2rem;font-weight:bold;letter-spacing:0.3em;color:#7c3aed;padding:16px 0">${code}</div>
        <p style="color:#6b7280;font-size:0.85rem">If you didn't request this, you can ignore this email — nothing has been verified.</p>
      </div>
    `

  // An edit that drops {{code}} would send a verification email with no code in it, and the
  // person would have no way to finish. Cheap to guard against, so the code goes back in.
  if (!html.includes(String(code))) {
    html += `<div style="font-family:sans-serif;max-width:480px;margin:auto;font-size:2rem;font-weight:bold;letter-spacing:0.3em;color:#7c3aed;padding:16px 0">${escapeHtml(code)}</div>`
  }

  if (!transporter) {
    console.log(`[DEV] Website verification code for ${email} (${domain}): ${code}`)
    return
  }
  await transporter.sendMail({ from: MAIL_FROM, to: email, subject, html })
}

// The code for joining (or signing back in to) the Christmas giveaway. Like the website code,
// always sent and the code put back if an edit to the template dropped it.
export async function sendGiveawayCodeEmail(email, code) {
  const setting = await getEmailSetting('giveaway_code')
  const vars = { appName: APP_NAME, code: escapeHtml(code) }
  const subject = setting ? render(setting.subject, vars) : `Your Christmas giveaway code: ${code}`
  let html = setting ? render(setting.body_html, vars) : `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#b91c1c">25 Days of Christmas</h2>
        <p>Here is your code for the Christmas giveaway. It expires in 15 minutes.</p>
        <div style="font-size:2rem;font-weight:bold;letter-spacing:0.3em;color:#b91c1c;padding:16px 0">${escapeHtml(code)}</div>
      </div>
    `
  if (!html.includes(String(code))) {
    html += `<div style="font-family:sans-serif;max-width:480px;margin:auto;font-size:2rem;font-weight:bold;letter-spacing:0.3em;color:#b91c1c;padding:16px 0">${escapeHtml(code)}</div>`
  }

  if (!transporter) {
    console.log(`[DEV] Giveaway code for ${email}: ${code}`)
    return
  }
  await transporter.sendMail({ from: MAIL_FROM, to: email, subject, html })
}

// The Christmas Grand Prize Draw winner. Always sent (the winner must hear about it).
export async function sendGiveawayDrawWinnerEmail(email, { code, prizeName, claimDeadline }) {
  const setting = await getEmailSetting('giveaway_draw_winner')
  const deadline = new Date(`${claimDeadline}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  const claimUrl = `${config.frontendUrl}/claim?code=${encodeURIComponent(code)}`
  const vars = { appName: APP_NAME, code: escapeHtml(code), prizeName: escapeHtml(prizeName), claimUrl, claimDeadline: deadline }
  const subject = setting ? render(setting.subject, vars) : `You won the Grand Prize: ${prizeName}`
  let html = setting ? render(setting.body_html, vars) : `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#b91c1c">You won the Grand Prize Draw!</h2>
        <p>You won <strong>${escapeHtml(prizeName)}</strong>. Your prize code is <strong>${escapeHtml(code)}</strong>.</p>
        <p><a href="${claimUrl}">Claim it on ${APP_NAME}</a> by ${deadline}.</p>
      </div>
    `
  if (!html.includes(String(code))) html += `<p style="font-family:sans-serif">Your prize code: <strong>${escapeHtml(code)}</strong></p>`

  if (!transporter) {
    console.log(`[DEV] Grand Prize Draw winner email for ${email}: ${code}`)
    return
  }
  await transporter.sendMail({ from: MAIL_FROM, to: email, subject, html })
}

// A week before free Pro time (e.g. won in the Christmas giveaway) runs out. Returns false when
// the template is switched off in System Emails.
export async function sendProEndingSoonEmail(email, name, endsAt, userId) {
  const setting = await getEmailSetting('pro_ending_soon')
  if (setting && !setting.enabled) return false

  const endDate = new Date(endsAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  const upgradeUrl = `${config.frontendUrl}/chat`
  const vars = { appName: APP_NAME, name: escapeHtml(name || 'there'), endDate, upgradeUrl }
  const subject = setting ? render(setting.subject, vars) : `Your free ${APP_NAME} Pro ends on ${endDate}`
  const opt = optionalEmail(userId, 'reminders')
  const html = (setting ? render(setting.body_html, vars) : `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#7c3aed">Your Pro time is almost up</h2>
        <p>Hi ${escapeHtml(name || 'there')}, your free ${APP_NAME} Pro ends on <strong>${endDate}</strong>. After that your account moves to the free plan.</p>
        <p><a href="${upgradeUrl}" style="color:#7c3aed;font-weight:bold">Keep Pro</a></p>
      </div>
    `) + opt.footer

  if (!transporter) {
    console.log(`[DEV] Pro ending soon email for ${email} (ends ${endDate})${opt.headers ? ' (with unsubscribe)' : ''}`)
    return true
  }
  await transporter.sendMail({ from: MAIL_FROM, to: email, subject, html, headers: opt.headers })
  return true
}

// For emails a member can switch off: a footer with an unsubscribe link and a link to their
// settings, and the List-Unsubscribe headers mail apps use for their own one-click Unsubscribe
// button (also something Gmail and Yahoo check before trusting a sender). Without a userId
// (should not happen) the email goes out without them.
function optionalEmail(userId, kind) {
  if (!userId) return { footer: '', headers: undefined }
  const page = unsubscribePageUrl(userId, kind)
  const footer = `
      <div style="font-family:sans-serif;max-width:480px;margin:24px auto 0;padding-top:12px;border-top:1px solid #e5e7eb;color:#9ca3af;font-size:12px;line-height:1.5">
        You get these ${EMAIL_KIND_LABELS[kind]} because you have a ${APP_NAME} account.
        <a href="${page}" style="color:#6b7280">Unsubscribe</a> ·
        <a href="${config.frontendUrl}/chat" style="color:#6b7280">Email settings</a>
      </div>`
  return {
    footer,
    headers: {
      'List-Unsubscribe': `<${oneClickUrl(userId, kind)}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  }
}

// Nudges a member who signed up but has not finished the identity check (admin panel button).
// Returns false when the template is switched off in System Emails, so the admin is told nothing
// was sent instead of being told it worked.
export async function sendKycReminderEmail(email, name, userId) {
  const setting = await getEmailSetting('kyc_reminder')
  if (setting && !setting.enabled) return false

  const verifyUrl = `${config.frontendUrl}/verify`
  const vars = { appName: APP_NAME, name: escapeHtml(name || 'there'), verifyUrl }
  const subject = setting ? render(setting.subject, vars) : `Finish verifying your identity on ${APP_NAME}`
  const opt = optionalEmail(userId, 'reminders')
  const html = (setting ? render(setting.body_html, vars) : `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#7c3aed">You're one step away</h2>
        <p>Hi ${escapeHtml(name || 'there')}, your account is ready, but you still need to verify your identity before you can start chatting.</p>
        <p><a href="${verifyUrl}" style="color:#7c3aed;font-weight:bold">Verify my identity</a></p>
      </div>
    `) + opt.footer

  if (!transporter) {
    console.log(`[DEV] KYC reminder for ${email}${opt.headers ? ' (with unsubscribe)' : ''}`)
    return true
  }
  await transporter.sendMail({ from: MAIL_FROM, to: email, subject, html, headers: opt.headers })
  return true
}

// "4 hours", "1 hour" or "less than an hour", rounded down so the email never promises more time
// than is left.
export function timeLeftText(deadline, now = Date.now()) {
  const hours = Math.floor((new Date(deadline).getTime() - now) / 3600000)
  if (hours < 1) return 'less than an hour'
  return hours === 1 ? '1 hour' : `${hours} hours`
}

// A new member who has not verified yet, with time left before their 24 hours run out
// (jobs/kycDeadlineReminder.js). Returns false when the template is switched off in System Emails.
export async function sendKycDeadlineReminderEmail(email, name, deadline, userId) {
  const setting = await getEmailSetting('kyc_deadline_reminder')
  if (setting && !setting.enabled) return false

  const hoursLeft = timeLeftText(deadline)
  const verifyUrl = `${config.frontendUrl}/verify`
  const vars = { appName: APP_NAME, name: escapeHtml(name || 'there'), hoursLeft, verifyUrl }
  const subject = setting ? render(setting.subject, vars) : `Verify your ID within ${hoursLeft} to keep your ${APP_NAME} account`
  const opt = optionalEmail(userId, 'reminders')
  const html = (setting ? render(setting.body_html, vars) : `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#7c3aed">Finish your ID check</h2>
        <p>Hi ${escapeHtml(name || 'there')}, you have <strong>${hoursLeft}</strong> left to verify your ID on ${APP_NAME}.</p>
        <p><a href="${verifyUrl}" style="color:#7c3aed;font-weight:bold">Verify my ID</a></p>
      </div>
    `) + opt.footer

  if (!transporter) {
    console.log(`[DEV] Verify deadline reminder for ${email} (${hoursLeft} left)${opt.headers ? ' (with unsubscribe)' : ''}`)
    return true
  }
  await transporter.sendMail({ from: MAIL_FROM, to: email, subject, html, headers: opt.headers })
  return true
}

export async function sendWelcomeEmail(email, name) {
  const setting = await getEmailSetting('welcome')
  if (setting && !setting.enabled) return

  const vars = { appName: APP_NAME, name: escapeHtml(name || 'there') }
  const subject = setting ? render(setting.subject, vars) : `Welcome to ${APP_NAME}, ${name || 'there'}!`
  const html = setting ? render(setting.body_html, vars) : `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#7c3aed">You're verified — welcome to ${APP_NAME}!</h2>
        <p>Hi ${escapeHtml(name || 'there')}, your identity verification is complete and your account is fully active.</p>
        <p>You can now message, call and connect with anyone on ${APP_NAME}.</p>
      </div>
    `

  if (!transporter) {
    console.log(`[DEV] Welcome email for ${email}`)
    return
  }
  await transporter.sendMail({ from: MAIL_FROM, to: email, subject, html })
}

export async function sendUnreadMessageEmail(email, name, senderName, userId) {
  const setting = await getEmailSetting('unread_message')
  if (setting && !setting.enabled) return

  const vars = { appName: APP_NAME, name: escapeHtml(name || 'there'), senderName: escapeHtml(senderName || 'Someone') }
  const subject = setting ? render(setting.subject, vars) : `You have an unread message on ${APP_NAME}`
  const opt = optionalEmail(userId, 'unread')
  const html = (setting ? render(setting.body_html, vars) : `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#7c3aed">You have an unread message</h2>
        <p>Hi ${escapeHtml(name || 'there')}, ${escapeHtml(senderName || 'Someone')} sent you a message on ${APP_NAME} over a day ago and it's still unread.</p>
        <p style="color:#6b7280;font-size:0.85rem">Log in to ${APP_NAME} to read and reply.</p>
      </div>
    `) + opt.footer

  if (!transporter) {
    console.log(`[DEV] Unread message email for ${email} (from ${senderName})${opt.headers ? ' (with unsubscribe)' : ''}`)
    return
  }
  await transporter.sendMail({ from: MAIL_FROM, to: email, subject, html, headers: opt.headers })
}

export async function sendTwoFactorEnabledEmail(email) {
  const setting = await getEmailSetting('two_factor_enabled')
  if (setting && !setting.enabled) return

  const vars = { appName: APP_NAME }
  const subject = setting ? render(setting.subject, vars) : 'Two-factor authentication enabled'
  const html = setting ? render(setting.body_html, vars) : `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#7c3aed">2FA is now enabled</h2>
        <p>Two-factor authentication was just turned on for your ${APP_NAME} account.</p>
        <p style="color:#6b7280;font-size:0.85rem">If you didn't do this, contact support immediately.</p>
      </div>
    `

  if (!transporter) {
    console.log(`[DEV] 2FA enabled email for ${email}`)
    return
  }
  await transporter.sendMail({ from: MAIL_FROM, to: email, subject, html })
}

export async function sendPasswordChangedEmail(email) {
  const setting = await getEmailSetting('password_changed')
  if (setting && !setting.enabled) return

  const vars = { appName: APP_NAME }
  const subject = setting ? render(setting.subject, vars) : 'Your password was changed'
  const html = setting ? render(setting.body_html, vars) : `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#7c3aed">Password updated</h2>
        <p>Your ${APP_NAME} account password was just changed.</p>
        <p style="color:#6b7280;font-size:0.85rem">If you didn't do this, contact support immediately.</p>
      </div>
    `

  if (!transporter) {
    console.log(`[DEV] Password changed email for ${email}`)
    return
  }
  await transporter.sendMail({ from: MAIL_FROM, to: email, subject, html })
}

export async function sendEmailChangedEmail(oldEmail, newEmail) {
  const setting = await getEmailSetting('email_changed')
  if (setting && !setting.enabled) return

  const vars = { appName: APP_NAME, newEmail: escapeHtml(newEmail) }
  const subject = setting ? render(setting.subject, vars) : 'Your account email was changed'
  const html = setting ? render(setting.body_html, vars) : `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#7c3aed">Email address updated</h2>
        <p>The email address on your ${APP_NAME} account was changed to ${escapeHtml(newEmail)}.</p>
        <p style="color:#6b7280;font-size:0.85rem">If you didn't do this, contact support immediately.</p>
      </div>
    `

  if (!transporter) {
    console.log(`[DEV] Email changed notice for ${oldEmail} (new: ${newEmail})`)
    return
  }
  await transporter.sendMail({ from: MAIL_FROM, to: oldEmail, subject, html })
}

export async function sendWebsiteVerifiedEmail(email, url) {
  const setting = await getEmailSetting('website_verified')
  if (setting && !setting.enabled) return

  const vars = { appName: APP_NAME, url: escapeHtml(url) }
  const subject = setting ? render(setting.subject, vars) : 'Your website has been verified'
  const html = setting ? render(setting.body_html, vars) : `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#7c3aed">You've successfully verified your website</h2>
        <p>${escapeHtml(url)} is now a verified website on your ${APP_NAME} profile.</p>
        <p>Do you have employees? They can add their own verified website the same way — just have them go through the same verification flow from their profile settings.</p>
      </div>
    `

  if (!transporter) {
    console.log(`[DEV] Website verified email for ${email} (${url})`)
    return
  }
  await transporter.sendMail({ from: MAIL_FROM, to: email, subject, html })
}

export async function sendAdminNewSignupEmail({ username, email, fullName }) {
  const setting = await getEmailSetting('admin_new_signup')
  if (setting && !setting.enabled) return

  const vars = { appName: APP_NAME, username: escapeHtml(username), email: escapeHtml(email), fullName: escapeHtml(fullName) }
  const subject = setting ? render(setting.subject, vars) : `[${APP_NAME}] New signup: ${username}`
  const html = setting ? render(setting.body_html, vars) : `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#7c3aed">New signup</h2>
        <p><strong>Username:</strong> @${escapeHtml(username)}</p>
        <p><strong>Email:</strong> ${escapeHtml(email)}</p>
        <p><strong>Name:</strong> ${escapeHtml(fullName)}</p>
      </div>
    `

  if (!transporter) {
    console.log(`[DEV] Admin new-signup notice for @${username} (${email})`)
    return
  }
  await transporter.sendMail({ from: MAIL_FROM, to: SUPPORT_EMAIL, subject, html })
}

export async function sendInviteEmail(toEmail, { senderName, message }) {
  const setting = await getEmailSetting('invite')
  if (setting && !setting.enabled) return

  const signupUrl = `${config.frontendUrl}/signup`
  const vars = { appName: APP_NAME, senderName: escapeHtml(senderName || 'Someone'), message: escapeHtml(message || ''), signupUrl }
  const subject = setting ? render(setting.subject, vars) : `${senderName || 'Someone'} invited you to join ${APP_NAME}`
  const html = setting ? render(setting.body_html, vars) : `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#7c3aed">${escapeHtml(senderName || 'Someone')} invited you to ${APP_NAME}</h2>
        <p style="white-space:pre-wrap;border-left:3px solid #7c3aed;padding-left:12px">${escapeHtml(message || '')}</p>
        <p style="margin-top:20px"><a href="${signupUrl}" style="background:#7c3aed;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px;display:inline-block">Join ${APP_NAME}</a></p>
      </div>
    `

  if (!transporter) {
    console.log(`[DEV] Invite email for ${toEmail} from ${senderName}`)
    return
  }
  await transporter.sendMail({ from: MAIL_FROM, to: toEmail, subject, html })
}

export async function sendFeedbackNotification({ type, message, userEmail, username }) {
  const label = FEEDBACK_TYPE_LABELS[type] || 'Other'
  const setting = await getEmailSetting('feedback_notification')
  if (setting && !setting.enabled) return

  const vars = { label, username: escapeHtml(username), userEmail: escapeHtml(userEmail), message: escapeHtml(message) }
  const subject = setting ? render(setting.subject, vars) : `[${label}] Feedback from @${username}`
  const html = setting ? render(setting.body_html, vars) : `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#7c3aed">${label}</h2>
        <p><strong>From:</strong> @${escapeHtml(username)} (${escapeHtml(userEmail)})</p>
        <p style="white-space:pre-wrap;border-left:3px solid #7c3aed;padding-left:12px">${escapeHtml(message)}</p>
      </div>
    `

  if (!transporter) {
    console.log(`[DEV] Feedback (${label}) from ${userEmail}: ${message}`)
    return
  }
  await transporter.sendMail({ from: MAIL_FROM, to: SUPPORT_EMAIL, replyTo: userEmail, subject, html })
}

// A visitor's message from the help bubble on the public site (no account needed). Goes to the
// support inbox with Reply-To set to the visitor, so answering is just replying.
export async function sendSupportContactEmail({ name, email, message, page }) {
  const subject = `[${APP_NAME}] Help request from ${name}`
  const html = `
      <div style="font-family:sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#7c3aed">Help request</h2>
        <p><strong>From:</strong> ${escapeHtml(name)} (${escapeHtml(email)})</p>
        ${page ? `<p><strong>Page:</strong> ${escapeHtml(page)}</p>` : ''}
        <p style="white-space:pre-wrap;border-left:3px solid #7c3aed;padding-left:12px">${escapeHtml(message)}</p>
        <p style="color:#6b7280;font-size:12px">Reply to this email to answer them.</p>
      </div>
    `

  if (!transporter) {
    console.log(`[DEV] Help request from ${name} <${email}>: ${message}`)
    return
  }
  await transporter.sendMail({ from: MAIL_FROM, to: SUPPORT_EMAIL, replyTo: email, subject, html })
}

// Error monitoring (services/errorMonitor.service.js): a new error, or one that came back after
// it was resolved. To ALERT_EMAILS (comma separated), else the support inbox.
const ALERT_EMAILS = (process.env.ALERT_EMAILS || SUPPORT_EMAIL).split(',').map((e) => e.trim()).filter(Boolean)

export async function sendErrorAlertEmail({ source, message, path, method, count, reopened }) {
  const where = source === 'client' ? 'in a member\'s browser' : 'on the server'
  const subject = `[${APP_NAME}] ${reopened ? 'Error is back' : 'New error'} ${where}: ${String(message).slice(0, 80)}`
  const adminUrl = `${config.frontendUrl}/admin/errors`
  const html = `
      <div style="font-family:sans-serif;max-width:560px;margin:auto">
        <h2 style="color:#b91c1c">${reopened ? 'An error you marked resolved is happening again' : 'A new error happened'} ${where}</h2>
        <p style="font-family:monospace;background:#f3f4f6;padding:10px 12px;border-radius:8px;white-space:pre-wrap">${escapeHtml(message)}</p>
        ${path ? `<p><strong>Where:</strong> ${escapeHtml(method ? `${method} ` : '')}${escapeHtml(path)}</p>` : ''}
        <p><strong>Times so far:</strong> ${count}</p>
        <p style="padding:8px 0"><a href="${adminUrl}" style="background:#7c3aed;color:#fff;text-decoration:none;font-weight:bold;padding:10px 20px;border-radius:10px;display:inline-block">See it in the admin panel</a></p>
        <p style="color:#6b7280;font-size:12px">You get one email per error, at most once an hour.</p>
      </div>
    `
  if (!transporter) {
    console.log(`[DEV] Error alert (${source}): ${message}`)
    return
  }
  await transporter.sendMail({ from: MAIL_FROM, to: ALERT_EMAILS.join(', '), subject, html })
}
