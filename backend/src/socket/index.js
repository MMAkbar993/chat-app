import { Server } from 'socket.io'
import jwt from 'jsonwebtoken'
import { config } from '../config/env.js'
import { query } from '../config/database.js'
import { createMessage, markMessagesDelivered, markMessagesRead, getMessageById } from '../db/queries/messages.js'
import { getParticipants, isParticipant, unhideParticipants, isAdminsOnlyMessaging } from '../db/queries/conversations.js'
import { createCall, updateCallStatus, getMonthlyCallSecondsUsed, getCallById, markCallAnswered, finishCall, isInCall } from '../db/queries/calls.js'
import { findUserById } from '../db/queries/users.js'
import { isAccessTokenPayload, sessionStillValid } from '../middleware/auth.js'
import { isAllowedOrigin } from '../utils/allowedOrigin.js'
import { toggleReaction, getReactionsForMessage } from '../db/queries/reactions.js'
import { isProUser, FREE_CALL_SECONDS_PER_MONTH } from '../utils/plan.js'

let io = null
const onlineUsers = new Map()       // userId → socket count
const groupCallRooms = new Map()    // callId → Map<userId, { name, avatar }>
const activeCalls = new Map()       // userId → callId (users currently on a live call)
const pendingGroupCalls = new Map() // callId → { callerId, pending: Set<userId> }
const recentSends = new Map()       // "userId:clientId" → Promise of the ack, so a resend is not a second message
const RECENT_SEND_TTL_MS = 5 * 60 * 1000

// Live actions that reach another member need a verified ID, the same rule as the API
// (middleware/requireVerified.js). A member inside their 24 hours to verify can stay connected
// (to see their notifications and when they become verified) but cannot do any of these.
const VERIFIED_ONLY_EVENTS = new Set([
  'send-message', 'toggle-reaction', 'typing', 'stop-typing',
  'call-initiate', 'call-accept', 'group-call-join',
])

function groupBySender(rows) {
  const map = {}
  rows.forEach(({ id, sender_id }) => {
    if (!map[sender_id]) map[sender_id] = []
    map[sender_id].push(id)
  })
  return map
}

export function getIo() {
  return io
}

// Accurate for a single process only (PM2 configured for one instance per DEPLOY.md) — if this
// ever runs as multiple instances, online counts would need to move to a shared store (Redis).
export function getOnlineUserCount() {
  return onlineUsers.size
}

export function initSocket(httpServer) {
  io = new Server(httpServer, {
    // Same origin rule as the API (utils/allowedOrigin.js): checked in allowRequest, which sees the
    // request (and so the address it came in on); the CORS headers then reflect that origin.
    cors: {
      origin: true,
      credentials: true,
    },
    allowRequest: (req, callback) => callback(null, isAllowedOrigin(req.headers.origin, req)),
  })

  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token
    if (!token) return next(new Error('No token'))
    try {
      const payload = jwt.verify(token, config.jwtSecret)
      // Same rules as the API: only a real sign-in token, never a two factor step or reset token,
      // and not for a blocked account or a session older than the last password change.
      if (!isAccessTokenPayload(payload)) return next(new Error('Invalid token'))
      const user = await findUserById(payload.id)
      if (!sessionStillValid(payload, user)) return next(new Error('Invalid token'))
      socket.userId = payload.id
      next()
    } catch {
      next(new Error('Invalid token'))
    }
  })

  io.on('connection', (socket) => {
    const userId = socket.userId

    // Checked against the database until the member is verified; verification is never undone
    // while connected, so after that the answer is remembered for this connection.
    let verified = false
    socket.use(async ([event, ...args], next) => {
      if (verified || !VERIFIED_ONLY_EVENTS.has(event)) return next()
      const user = await findUserById(userId).catch(() => null)
      if (user?.kyc_status === 'verified') { verified = true; return next() }
      const ack = args[args.length - 1]
      if (typeof ack === 'function') ack({ ok: false, error: 'Please verify your ID first. It takes about 2 minutes.', code: 'verify_first' })
      if (event === 'call-initiate') socket.emit('call-blocked', { reason: 'verify_first' })
    })
    onlineUsers.set(userId, (onlineUsers.get(userId) || 0) + 1)

    socket.join(`user:${userId}`)

    socket.on('join-conversation', async (conversationId) => {
      // Only members may join a chat's room (typing indicators) or mark its messages delivered.
      if (!(await isParticipant(conversationId, userId).catch(() => false))) return
      socket.join(`conv:${conversationId}`)
      try {
        const updated = await markMessagesDelivered(conversationId, userId)
        if (updated.length > 0) {
          const bySender = groupBySender(updated)
          for (const [senderId, messageIds] of Object.entries(bySender)) {
            io.to(`user:${senderId}`).emit('message-status-updated', { messageIds, status: 'delivered', conversationId })
          }
        }
      } catch (err) {
        console.error('mark-delivered failed', err)
      }
    })

    socket.on('leave-conversation', (conversationId) => {
      socket.leave(`conv:${conversationId}`)
    })

    socket.on('mark-read', async ({ conversationId }) => {
      try {
        if (!(await isParticipant(conversationId, userId))) return
        const updated = await markMessagesRead(conversationId, userId)
        if (updated.length > 0) {
          const bySender = groupBySender(updated)
          for (const [senderId, messageIds] of Object.entries(bySender)) {
            io.to(`user:${senderId}`).emit('message-status-updated', { messageIds, status: 'read', conversationId })
          }
        }
      } catch (err) {
        console.error('mark-read failed', err)
      }
    })

    // `ack` lets the sender find out whether this actually landed. Without it a send into a
    // half-dead socket looks identical to a successful one from the client's side.
    socket.on('send-message', async ({ conversationId, content, messageType = 'text', mediaUrl, fileName, replyToMessageId, clientId }, ack) => {
      // A resend of a message we already have (the sender's app retried after a slow reply, or
      // they pressed Enter twice) gets the original's answer instead of a second copy.
      const sendKey = typeof clientId === 'string' && clientId.length <= 64 ? `${userId}:${clientId}` : null
      if (sendKey && recentSends.has(sendKey)) {
        const earlier = await recentSends.get(sendKey).catch(() => null)
        if (earlier?.ok) return ack?.(earlier)
      }
      let settle = () => {}
      if (sendKey) {
        recentSends.set(sendKey, new Promise((resolve) => { settle = resolve }))
        setTimeout(() => recentSends.delete(sendKey), RECENT_SEND_TTL_MS)
      }
      const reply = (res) => { settle(res); ack?.(res) }
      try {
        const ok = await isParticipant(conversationId, userId)
        if (!ok) return reply({ ok: false, error: 'Not a participant' })

        const participants = await getParticipants(conversationId)

        // Announcement-mode groups: only admins may post. Checked here rather than only in the
        // UI, since the UI hiding the input is a courtesy, not a security boundary — a member
        // could otherwise still emit send-message by hand.
        const convRestricted = await isAdminsOnlyMessaging(conversationId)
        if (convRestricted) {
          const senderRole = participants.find((p) => p.id === userId)?.role
          if (senderRole !== 'admin') {
            return reply({ ok: false, error: 'Only admins can send messages in this group' })
          }
        }

        const recipient = participants.find((p) => p.id !== userId)
        const isRecipientOnline = recipient && (onlineUsers.get(recipient.id) || 0) > 0
        const status = isRecipientOnline ? 'delivered' : 'sent'

        const msg = await createMessage({ conversationId, senderId: userId, content, messageType, mediaUrl, fileName, replyToMessageId, status })
        await unhideParticipants(conversationId)

        const [sender, replyMsg] = await Promise.all([
          findUserById(userId),
          replyToMessageId ? getMessageById(replyToMessageId) : Promise.resolve(null),
        ])

        const replyMediaUrl =
          replyMsg?.media_url ||
          (replyMsg?.message_type && replyMsg.message_type !== 'text' ? replyMsg.content : null) ||
          null

        const fullMsg = {
          ...msg,
          sender_id: userId,
          sender_name: sender?.full_name || null,
          sender_display_name: sender?.display_name || null,
          sender_avatar: sender?.avatar_url || null,
          reply_content: replyMsg?.message_type === 'text' ? (replyMsg?.content || null) : null,
          reply_message_type: replyMsg?.message_type || null,
          reply_media_url: replyMediaUrl,
          reply_sender_name: replyMsg?.sender_display_name || replyMsg?.sender_name || null,
          // Lets the sender's app swap its "sending" bubble for this one.
          client_id: sendKey ? clientId : null,
        }

        // Emit to all participants (including sender for echo)
        participants.forEach((p) => {
          io.to(`user:${p.id}`).emit('new-message', fullMsg)
        })
        reply({ ok: true, id: msg.id })
      } catch (err) {
        console.error('send-message error:', err)
        reply({ ok: false, error: 'Could not send' })
      }
    })

    // Typing goes out only from a socket that joined the chat's room, which needs membership.
    socket.on('typing', ({ conversationId } = {}) => {
      if (!socket.rooms.has(`conv:${conversationId}`)) return
      socket.to(`conv:${conversationId}`).emit('user-typing', { conversationId, userId })
    })

    socket.on('stop-typing', ({ conversationId } = {}) => {
      if (!socket.rooms.has(`conv:${conversationId}`)) return
      socket.to(`conv:${conversationId}`).emit('user-stop-typing', { conversationId, userId })
    })

    // --- Message Reactions ---

    socket.on('toggle-reaction', async ({ messageId, conversationId, emoji }) => {
      try {
        const ok = await isParticipant(conversationId, userId)
        if (!ok) return
        await toggleReaction(messageId, userId, emoji)
        const reactions = await getReactionsForMessage(messageId)
        const participants = await getParticipants(conversationId)
        participants.forEach((p) => {
          io.to(`user:${p.id}`).emit('reaction-updated', { messageId, conversationId, reactions })
        })
      } catch (err) {
        console.error('toggle-reaction error:', err)
      }
    })

    // --- WebRTC Call Signaling ---

    socket.on('call-initiate', async ({ targetUserId, callType, conversationId: requestedConversationId }) => {
      let conversationId = requestedConversationId
      try {
        const caller = await findUserById(userId)
        if (!isProUser(caller)) {
          const usedSeconds = await getMonthlyCallSecondsUsed(userId)
          if (usedSeconds >= FREE_CALL_SECONDS_PER_MONTH) {
            socket.emit('call-blocked', { reason: 'limit_reached' })
            return
          }
        }

        if (!targetUserId && conversationId) {
          // Group call: only a member of the group may start one (and ring everyone in it).
          if (!(await isParticipant(conversationId, userId))) return
          // Group call: ring all available participants
          const [participants, convResult] = await Promise.all([
            getParticipants(conversationId),
            query('SELECT name FROM conversations WHERE id = $1', [conversationId]),
          ])
          const conversationName = convResult.rows[0]?.name || 'Group'
          const call = await createCall({ callerId: userId, calleeId: null, conversationId, callType })
          activeCalls.set(userId, call.id)
          socket.emit('call-created', { call })
          const invitedIds = new Set()
          participants
            .filter((p) => p.id !== userId)
            .forEach((p) => {
              if (activeCalls.has(p.id)) return // skip busy members
              invitedIds.add(p.id)
              io.to(`user:${p.id}`).emit('incoming-call', {
                callId: call.id,
                callerId: userId,
                callType,
                conversationId,
                isGroup: true,
                conversationName,
                callerName: caller?.display_name || caller?.full_name || 'Unknown',
                callerAvatar: caller?.avatar_url || null,
              })
            })
          if (invitedIds.size > 0) {
            pendingGroupCalls.set(call.id, { callerId: userId, pending: invitedIds })
          }
          return
        }

        // Direct call: a conversation is only recorded on the call if both people are in it, so a
        // call cannot be used to post its "call ended" message into somebody else's chat.
        if (typeof targetUserId !== 'string' || targetUserId === userId) return
        if (conversationId && !((await isParticipant(conversationId, userId)) && (await isParticipant(conversationId, targetUserId)))) {
          conversationId = null
        }
        // Direct call — check if target is busy
        if (activeCalls.has(targetUserId)) {
          const call = await createCall({ callerId: userId, calleeId: targetUserId, conversationId, callType })
          await updateCallStatus(call.id, 'busy', new Date())
          socket.emit('call-created', { call })
          socket.emit('call-busy', { callId: call.id, targetUserId })
          return
        }

        const call = await createCall({ callerId: userId, calleeId: targetUserId, conversationId, callType })
        activeCalls.set(userId, call.id)
        socket.emit('call-created', { call })
        io.to(`user:${targetUserId}`).emit('incoming-call', {
          callId: call.id,
          callerId: userId,
          callType,
          conversationId,
          callerName: caller?.display_name || caller?.full_name || 'Unknown',
          callerAvatar: caller?.avatar_url || null,
        })
      } catch (err) {
        console.error('call-initiate error:', err)
      }
    })

    socket.on('call-accept', async ({ callId }) => {
      try {
        // Only someone who was called can answer, and the caller is the one on record, not
        // whoever the browser names. The server starts the call's clock here.
        const call = await getCallById(callId)
        if (!call || call.caller_id === userId || !(await isInCall(call, userId))) return
        await markCallAnswered(callId)
        activeCalls.set(userId, callId)
        pendingGroupCalls.delete(callId) // call is now live; remaining declines don't affect caller
        io.to(`user:${call.caller_id}`).emit('call-accepted', { callId })
        // Every device this user is signed in on received the incoming-call ring. Only the one
        // that answered knows about it, so the others sit there ringing and — after their
        // 30s no-answer timer — emit call-reject, which used to tear down the live call and
        // log it as missed. Tell the rest to dismiss. socket.to() excludes this socket.
        socket.to(`user:${userId}`).emit('call-handled', { callId })
      } catch (err) {
        console.error('call-accept error:', err)
      }
    })

    socket.on('call-reject', async ({ callId, callerId }) => {
      try {
        // A call that is already answered cannot be rejected. Without this, any stale ringing
        // modal — another device, a backgrounded tab, a reconnect replaying state — could end
        // a conversation that is actively in progress.
        const existing = await getCallById(callId)
        if (existing?.status === 'answered') return
        socket.to(`user:${userId}`).emit('call-handled', { callId })
        const groupPending = pendingGroupCalls.get(callId)
        if (groupPending) {
          // Group call — one person declining should not end the call for everyone
          groupPending.pending.delete(userId)
          if (groupPending.pending.size === 0) {
            // Everyone has declined — now it's truly missed
            pendingGroupCalls.delete(callId)
            activeCalls.delete(groupPending.callerId)
            const call = await updateCallStatus(callId, 'declined', new Date())
            io.to(`user:${groupPending.callerId}`).emit('call-rejected', { callId })
            if (call?.conversation_id) {
              const content = JSON.stringify({ call_type: call.call_type, status: 'missed' })
              const msg = await createMessage({ conversationId: call.conversation_id, senderId: groupPending.callerId, content, messageType: 'call', status: 'delivered' })
              const participants = await getParticipants(call.conversation_id)
              const fullMsg = { ...msg, sender_id: groupPending.callerId }
              participants.forEach((p) => io.to(`user:${p.id}`).emit('new-message', fullMsg))
            }
          }
          return
        }
        // Direct call
        const call = await updateCallStatus(callId, 'declined', new Date())
        activeCalls.delete(callerId)
        io.to(`user:${callerId}`).emit('call-rejected', { callId })
        if (call?.conversation_id) {
          const content = JSON.stringify({ call_type: call.call_type, status: 'missed' })
          const msg = await createMessage({ conversationId: call.conversation_id, senderId: call.caller_id, content, messageType: 'call', status: 'delivered' })
          const participants = await getParticipants(call.conversation_id)
          const fullMsg = { ...msg, sender_id: call.caller_id }
          participants.forEach((p) => io.to(`user:${p.id}`).emit('new-message', fullMsg))
        }
      } catch (err) {
        console.error('call-reject error:', err)
      }
    })

    socket.on('call-end', async ({ callId, conversationId }) => {
      try {
        // Only someone in the call can end it. Its length is measured by the server (answered to
        // now), never taken from the browser, and the "call ended" message only goes into the
        // call's own chat.
        const existing = await getCallById(callId)
        if (!existing || !(await isInCall(existing, userId))) return
        // If a group call was ended before anyone accepted, dismiss ringers and mark missed
        const groupPending = pendingGroupCalls.get(callId)
        if (groupPending) {
          pendingGroupCalls.delete(callId)
          groupPending.pending.forEach((uid) => io.to(`user:${uid}`).emit('call-ended', { callId }))
        }
        const callStatus = groupPending ? 'declined' : existing.answered_at ? 'answered' : existing.status
        const call = await finishCall(callId, callStatus)
        const durationSeconds = call ? call.duration_seconds : 0
        const otherParty = existing.caller_id === userId ? existing.callee_id : existing.caller_id
        activeCalls.delete(userId)
        if (otherParty) activeCalls.delete(otherParty)
        // A direct call made outside a chat may have no conversation on record: then the browser's
        // conversation is used only if both people in the call are in it.
        let convId = existing.conversation_id
        if (!convId && conversationId && existing.callee_id &&
            (await isParticipant(conversationId, existing.caller_id)) && (await isParticipant(conversationId, existing.callee_id))) {
          convId = conversationId
        }
        // Already ended by the other side: nothing more to record.
        if (!call) {
          if (otherParty) io.to(`user:${otherParty}`).emit('call-ended', { callId })
          return
        }
        if (convId) {
          const participants = await getParticipants(convId)
          participants.forEach((p) => {
            activeCalls.delete(p.id)
            if (p.id !== userId) io.to(`user:${p.id}`).emit('call-ended', { callId })
          })
          const msgStatus = groupPending ? 'missed' : 'ended'
          const content = JSON.stringify({ call_type: call.call_type, status: msgStatus, duration: durationSeconds || 0 })
          const msg = await createMessage({ conversationId: convId, senderId: call?.caller_id || userId, content, messageType: 'call', status: 'delivered' })
          const fullMsg = { ...msg, sender_id: call?.caller_id || userId }
          participants.forEach((p) => io.to(`user:${p.id}`).emit('new-message', fullMsg))
        } else if (otherParty) {
          io.to(`user:${otherParty}`).emit('call-ended', { callId })
        }
      } catch (err) {
        console.error('call-end error:', err)
      }
    })

    // WebRTC negotiation relay
    // --- Group Call Room ---

    socket.on('group-call-join', async ({ callId, conversationId }) => {
      try {
        const user = await findUserById(userId)
        const userInfo = {
          name: user?.display_name || user?.full_name || 'Unknown',
          avatar: user?.avatar_url || null,
        }

        if (!groupCallRooms.has(callId)) groupCallRooms.set(callId, new Map())
        const room = groupCallRooms.get(callId)

        // Send current participants back to the joiner
        const currentParticipants = Array.from(room.entries()).map(([uid, info]) => ({ id: uid, ...info }))
        socket.emit('group-call-joined', { callId, participants: currentParticipants })

        // Notify everyone already in the room
        socket.to(`groupCall:${callId}`).emit('group-call-user-joined', {
          callId,
          user: { id: userId, ...userInfo },
        })

        // Add to room and join the socket room
        room.set(userId, userInfo)
        socket.join(`groupCall:${callId}`)
      } catch (err) {
        console.error('group-call-join error:', err)
      }
    })

    socket.on('group-call-leave', ({ callId }) => {
      const room = groupCallRooms.get(callId)
      if (room) {
        room.delete(userId)
        if (room.size === 0) groupCallRooms.delete(callId)
      }
      socket.leave(`groupCall:${callId}`)
      socket.to(`groupCall:${callId}`).emit('group-call-user-left', { callId, userId })
    })

    // Emit current online list to the newly connected user
    socket.emit('online-users', { userIds: Array.from(onlineUsers.keys()) })
    // Broadcast this user coming online to everyone else
    socket.broadcast.emit('user-presence', { userId, online: true })

    socket.on('get-online-users', () => {
      socket.emit('online-users', { userIds: Array.from(onlineUsers.keys()) })
    })

    socket.on('disconnect', async () => {
      const count = onlineUsers.get(userId) || 0
      if (count <= 1) {
        onlineUsers.delete(userId)
        activeCalls.delete(userId)
        const lastSeenAt = new Date().toISOString()
        await query('UPDATE users SET last_seen_at = NOW() WHERE id = $1', [userId]).catch(() => {})
        io.emit('user-presence', { userId, online: false, lastSeenAt })
      } else {
        onlineUsers.set(userId, count - 1)
      }
      // Clean up any pending group calls this user started (caller disconnected)
      pendingGroupCalls.forEach((pending, callId) => {
        if (pending.callerId === userId) {
          pendingGroupCalls.delete(callId)
          pending.pending.forEach((uid) => io.to(`user:${uid}`).emit('call-ended', { callId }))
        } else {
          // Remove disconnected user from any group calls they were invited to
          pending.pending.delete(userId)
        }
      })
      // Clean up any group call rooms this user was in
      groupCallRooms.forEach((room, callId) => {
        if (room.has(userId)) {
          room.delete(userId)
          socket.to(`groupCall:${callId}`).emit('group-call-user-left', { callId, userId })
          if (room.size === 0) groupCallRooms.delete(callId)
        }
      })
    })
  })

  return io
}
