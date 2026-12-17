// Founder welcome, MySpace style: the moment a new member's ID check passes, a founder (Eddie)
// is added to their contacts and a personal hello arrives from the founder's account.
// It waits for verification because members cannot receive messages before it
// (middleware/requireVerified.js). Settings live in founder_welcome_settings (migration 069),
// edited under Admin → Tools → Founder Welcome.
import { query } from '../config/database.js'
import { createMessage } from '../db/queries/messages.js'
import { getDirectConversation, createConversation, addParticipant, getParticipants } from '../db/queries/conversations.js'
import { getIo } from '../socket/index.js'

export const MESSAGE_MAX = 2000

function cleanUsername(value) {
  return String(value || '').trim().replace(/^@/, '')
}

export async function getFounderWelcomeSettings() {
  const { rows: [row] } = await query(
    `SELECT enabled, founder_username, message, updated_at FROM founder_welcome_settings WHERE id = 1`
  )
  return row || null
}

export async function updateFounderWelcomeSettings({ enabled, founder_username, message }) {
  if (message !== undefined) {
    message = String(message).trim()
    if (!message) throw Object.assign(new Error('The welcome message cannot be empty'), { status: 400 })
    if (message.length > MESSAGE_MAX) throw Object.assign(new Error(`Keep the message under ${MESSAGE_MAX} characters`), { status: 400 })
  }
  if (founder_username !== undefined) {
    founder_username = cleanUsername(founder_username) || null
    if (founder_username) {
      const { rows } = await query(`SELECT 1 FROM users WHERE LOWER(username) = LOWER($1)`, [founder_username])
      if (!rows.length) throw Object.assign(new Error(`No Pulse member has the username "${founder_username}"`), { status: 400 })
    }
  }
  const { rows: [row] } = await query(
    `UPDATE founder_welcome_settings SET
       enabled = COALESCE($1, enabled),
       founder_username = CASE WHEN $2::boolean THEN $3 ELSE founder_username END,
       message = COALESCE($4, message),
       updated_at = NOW()
     WHERE id = 1
     RETURNING enabled, founder_username, message, updated_at`,
    [typeof enabled === 'boolean' ? enabled : null, founder_username !== undefined, founder_username ?? null, message ?? null]
  )
  return row
}

// The founder's username: the one set in the admin panel, otherwise the giveaway host.
export function founderUsername(settings) {
  return cleanUsername(settings?.founder_username) || cleanUsername(process.env.GIVEAWAY_HOST_USERNAME)
}

async function findFounder(settings) {
  const username = founderUsername(settings)
  if (!username) return null
  const { rows: [founder] } = await query(
    `SELECT id, full_name, display_name, avatar_url FROM users WHERE LOWER(username) = LOWER($1)`,
    [username]
  )
  return founder || null
}

export function fillMessage(template, member) {
  const first = (member.display_name || member.full_name || '').trim().split(/\s+/)[0] || 'there'
  return template.replace(/\{\{\s*name\s*\}\}/g, first)
}

// Called (without waiting) every time a member becomes verified. Does nothing unless this is the
// member's first time: founder_welcomed_at is claimed in one statement, so two verification
// callbacks arriving together still send one hello.
export async function welcomeNewMember(userId) {
  const settings = await getFounderWelcomeSettings()
  if (!settings?.enabled) return null
  const founder = await findFounder(settings)
  if (!founder) {
    console.warn('founder welcome: no founder account found, so no welcome was sent.')
    return null
  }
  if (founder.id === userId) return null

  const { rows: [member] } = await query(
    `UPDATE users SET founder_welcomed_at = NOW()
     WHERE id = $1 AND founder_welcomed_at IS NULL AND kyc_status = 'verified' AND is_admin = false
     RETURNING id, full_name, display_name`,
    [userId]
  )
  if (!member) return null

  try {
    // The founder goes into the member's contacts. The other way round is left out, so the
    // founder's own contact list does not fill up with every new member.
    await query(
      `INSERT INTO contacts (user_id, contact_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [member.id, founder.id]
    )

    let conv = await getDirectConversation(member.id, founder.id)
    if (!conv) {
      conv = await createConversation({ type: 'direct', createdBy: founder.id })
      await addParticipant(conv.id, founder.id)
      await addParticipant(conv.id, member.id)
    }

    const msg = await createMessage({
      conversationId: conv.id,
      senderId: founder.id,
      content: fillMessage(settings.message, member),
      messageType: 'text',
    })
    const fullMsg = {
      ...msg,
      sender_id: founder.id,
      sender_name: founder.full_name,
      sender_avatar: founder.avatar_url,
      sender_display_name: founder.display_name,
    }
    const io = getIo()
    const participants = await getParticipants(conv.id)
    participants.forEach((p) => io?.to(`user:${p.id}`).emit('new-message', fullMsg))
    return conv.id
  } catch (err) {
    // Let it be tried again the next time verification runs for this member.
    await query(`UPDATE users SET founder_welcomed_at = NULL WHERE id = $1`, [member.id]).catch(() => {})
    throw err
  }
}
