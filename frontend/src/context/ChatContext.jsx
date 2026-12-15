import { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useSocket } from './SocketContext'
import { useAuth } from './AuthContext'
import { playReceivedSound } from '../utils/sounds'
import { enrichMessagesWithReplyMeta, enrichMessageReplyMeta } from '../utils/replyPreview'
import {
  getConversations, getMessages, sendMessageApi, markReadApi, markUnreadApi,
  archiveConversation, pinConversation, favoriteConversation, muteConversation,
  deleteConversationApi, clearMessagesApi,
} from '../api/conversations'
import { useToast } from './ToastContext'
import { apiErrorMessage } from '../utils/apiError'
import { newClientId } from '../utils/clientId'

const ChatContext = createContext(null)

// Must match the backend's default page size in getMessages() — a returned page smaller
// than this is how we know we've reached the start of the conversation.
const MESSAGE_PAGE_SIZE = 50
// How far back a jump from search will page before giving up: 40 pages of 50 messages.
const MAX_JUMP_PAGES = 40

// How long to wait for the server to confirm a send before calling it failed. Long enough to
// ride out a brief blip on a slow connection, short enough that a genuinely dead socket
// surfaces while the user is still looking at the screen.
const SEND_ACK_TIMEOUT_MS = 6000

export function ChatProvider({ children }) {
  const { socket } = useSocket()
  const { user } = useAuth()
  const { showToast } = useToast()
  const convLoadFailedRef = useRef(false)
  const [conversations, setConversations] = useState([])
  const [activeConversation, setActiveConversation] = useState(null)
  const [messages, setMessages] = useState([])
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [typingUsers, setTypingUsers] = useState({})
  const [replyTo, setReplyToState] = useState(null)
  const [conversationFilter, setConversationFilter] = useState('all')
  const [onlineUsers, setOnlineUsers] = useState(new Set())
  const [lastSeenMap, setLastSeenMap] = useState({})
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false)
  const [hasMoreMessages, setHasMoreMessages] = useState(false)
  // { conversationId, messageId, at } — set when a message is opened from search, consumed by
  // ChatWindow, which scrolls to and highlights it. `at` makes a repeat click on the same
  // result a new request.
  const [jumpRequest, setJumpRequest] = useState(null)
  const activeConvRef = useRef(null)
  const conversationsRef = useRef([])
  // clientIds of our own messages the server has echoed back: proof a send landed even when its
  // answer was lost.
  const deliveredClientIds = useRef(new Set())
  const messagesRef = useRef([])
  // Guards against re-entrancy while a page is in flight, and against firing once the
  // server has told us there's nothing older left.
  const loadingOlderRef = useRef(false)
  const hasMoreRef = useRef(false)
  // conversationId -> unsent composer text. Lives here (not in MessageInput's own state) so a
  // draft survives MessageInput unmounting — which happens on every navigation away from the
  // Chats/Groups section, since ChatWindow only renders while one of those is active.
  const messageDrafts = useRef(new Map())

  useEffect(() => {
    conversationsRef.current = conversations
  }, [conversations])

  useEffect(() => {
    activeConvRef.current = activeConversation
  }, [activeConversation])

  useEffect(() => {
    messagesRef.current = messages
  }, [messages])

  const filteredConversations = useMemo(() => {
    let list
    if (conversationFilter === 'all')       list = conversations.filter((c) => !c.is_archived && !c.is_deleted)
    else if (conversationFilter === 'favourite') list = conversations.filter((c) => c.is_favorite && !c.is_archived && !c.is_deleted)
    else if (conversationFilter === 'pinned')    list = conversations.filter((c) => c.is_pinned && !c.is_archived && !c.is_deleted)
    else if (conversationFilter === 'archive')   list = conversations.filter((c) => c.is_archived && !c.is_deleted)
    else if (conversationFilter === 'trash')     list = conversations.filter((c) => c.is_deleted)
    else list = conversations.filter((c) => !c.is_deleted)
    return [...list].sort((a, b) => {
      if (conversationFilter === 'trash') return 0
      if (a.is_pinned === b.is_pinned) return 0
      return a.is_pinned ? -1 : 1
    })
  }, [conversations, conversationFilter])

  const loadConversations = useCallback(async () => {
    try {
      const data = await getConversations()
      const convs = data.conversations || []
      setConversations(convs)
      convLoadFailedRef.current = false
      setLastSeenMap((prev) => {
        const next = { ...prev }
        convs.forEach((c) => {
          if (c.other_user_id && c.other_user_last_seen_at) {
            next[c.other_user_id] = c.other_user_last_seen_at
          }
        })
        return next
      })
    } catch (err) {
      if (!convLoadFailedRef.current) showToast(apiErrorMessage(err, 'Could not load your chats'), 'error')
      convLoadFailedRef.current = true
    }
  }, [showToast])

  useEffect(() => {
    loadConversations()
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {})
    }
  }, [loadConversations])

  // opts.messageId: open the conversation at that message rather than at the newest one.
  const openConversation = useCallback(async (conv, opts = {}) => {
    if (opts.messageId) setJumpRequest({ conversationId: conv.id, messageId: opts.messageId, at: Date.now() })
    if (activeConvRef.current?.id === conv.id) return
    // Set now, not after the next render: the checks below compare against it.
    activeConvRef.current = conv
    setActiveConversation(conv)
    setMessages([])
    setLoadingMessages(true)
    // The member may open another chat before this one's messages arrive (more likely when the
    // server is slow). A late answer must then be dropped, or this chat's messages, names and
    // photos would appear inside the other one.
    const stillOpen = () => activeConvRef.current?.id === conv.id
    try {
      socket?.emit('join-conversation', conv.id)
      const data = await getMessages(conv.id)
      if (!stillOpen()) return
      const first = data.messages || []
      setMessages(enrichMessagesWithReplyMeta(first))
      // A full page back means there's very likely more history behind it; a short page
      // means we already have everything, so scrolling up shouldn't keep asking.
      const more = first.length >= MESSAGE_PAGE_SIZE
      hasMoreRef.current = more
      setHasMoreMessages(more)
      setLoadingMessages(false)
      await markReadApi(conv.id)
      if (!stillOpen()) return
      socket?.emit('mark-read', { conversationId: conv.id })
      setConversations((prev) =>
        prev.map((c) => (c.id === conv.id ? { ...c, unread_count: 0 } : c))
      )
    } catch (err) {
      if (!stillOpen()) return
      showToast(apiErrorMessage(err, 'Could not load this chat'), 'error')
    }
    if (stillOpen()) setLoadingMessages(false)
  }, [socket, showToast])

  // Older history is fetched a page at a time, keyed on the timestamp of the oldest message
  // we currently hold — the chat only ever loaded the most recent page before this, so
  // scrolling up simply hit a wall at whatever the 50th-newest message happened to be.
  const loadOlderMessages = useCallback(async () => {
    const conv = activeConvRef.current
    if (!conv || loadingOlderRef.current || !hasMoreRef.current) return
    const oldest = messagesRef.current[0]
    if (!oldest) return

    loadingOlderRef.current = true
    setLoadingOlderMessages(true)
    try {
      const data = await getMessages(conv.id, oldest.created_at)
      const older = data.messages || []
      if (older.length < MESSAGE_PAGE_SIZE) {
        hasMoreRef.current = false
        setHasMoreMessages(false)
      }
      if (older.length > 0) {
        setMessages((prev) => {
          // The page boundary can overlap if a message landed on the exact cutoff timestamp.
          const known = new Set(prev.map((m) => m.id))
          const fresh = older.filter((m) => !known.has(m.id))
          return fresh.length ? enrichMessagesWithReplyMeta([...fresh, ...prev]) : prev
        })
      }
    } catch (err) {
      showToast(apiErrorMessage(err, 'Could not load older messages'), 'error')
    }
    loadingOlderRef.current = false
    setLoadingOlderMessages(false)
  }, [showToast])

  // Pages back through the open conversation's history until messageId is loaded, then puts
  // everything fetched on screen in one update — so the view settles once instead of jumping
  // with every page. Returns whether the message was found. Capped, so a message from years
  // back cannot set off an unbounded run of requests.
  const loadUntilMessage = useCallback(async (messageId) => {
    const conv = activeConvRef.current
    if (!conv) return false
    let all = messagesRef.current
    if (all.some((m) => m.id === messageId)) return true
    if (loadingOlderRef.current) return false

    loadingOlderRef.current = true
    setLoadingOlderMessages(true)
    let more = hasMoreRef.current
    let found = false
    try {
      for (let page = 0; more && page < MAX_JUMP_PAGES; page++) {
        const oldest = all[0]
        if (!oldest) break
        const data = await getMessages(conv.id, oldest.created_at)
        if (activeConvRef.current?.id !== conv.id) return false
        const older = data.messages || []
        more = older.length >= MESSAGE_PAGE_SIZE
        const known = new Set(all.map((m) => m.id))
        const fresh = older.filter((m) => !known.has(m.id))
        if (!fresh.length) break
        all = [...fresh, ...all]
        if (fresh.some((m) => m.id === messageId)) { found = true; break }
      }
    } catch {
      // Network trouble: show whatever arrived and let the caller say it could not be found.
    }
    hasMoreRef.current = more
    setHasMoreMessages(more)
    if (all !== messagesRef.current) {
      messagesRef.current = all
      setMessages(enrichMessagesWithReplyMeta(all))
    }
    loadingOlderRef.current = false
    setLoadingOlderMessages(false)
    return found
  }, [])

  const clearJumpRequest = useCallback(() => setJumpRequest(null), [])

  const closeConversation = useCallback(() => {
    if (activeConvRef.current) {
      socket?.emit('leave-conversation', activeConvRef.current.id)
    }
    activeConvRef.current = null
    setActiveConversation(null)
    setMessages([])
  }, [socket])

  // Returns false when the message couldn't be handed off, so the composer can keep the text
  // and tell the user. Emitting on a disconnected socket silently goes nowhere — that's what
  // "I pressed send and nothing happened" was.
  // clientId names this one message, so the server can tell a retry from a new message. If the
  // first answer is slow we ask once more with the same id; the server never stores it twice.
  const sendMessage = useCallback(async (conversationId, content, messageType = 'text', replyToMessageId = null, caption = null, fileName = null, clientId = newClientId()) => {
    if (!socket) return false
    const isMedia = messageType !== 'text'
    const payload = {
      conversationId,
      content: isMedia ? (caption || null) : content,
      mediaUrl: isMedia ? content : null,
      // Uploads are stored under a randomised name; this carries the one the sender picked.
      fileName: isMedia ? fileName : null,
      messageType,
      replyToMessageId,
      clientId,
    }

    // Wait for the server to acknowledge rather than assuming the emit landed. socket.connected
    // stays true for up to ~45s after the network actually drops (until the heartbeat gives up),
    // so "is it connected?" is not a reliable answer to "did this send?" — only an ack is.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await socket.timeout(SEND_ACK_TIMEOUT_MS).emitWithAck('send-message', payload)
        return Boolean(res?.ok)
      } catch {
        // No answer in time. It may still have landed (its echo says so); otherwise try again.
        if (deliveredClientIds.current.has(clientId)) return true
      }
    }
    return deliveredClientIds.current.has(clientId)
  }, [socket])

  const setReplyTo = useCallback((msg) => {
    const mediaUrl = msg.media_url || (msg.message_type !== 'text' ? msg.content : null)
    setReplyToState(msg ? {
      id: msg.id,
      content: msg.message_type === 'text' ? msg.content : null,
      messageType: msg.message_type,
      mediaUrl,
      senderName: msg.sender_display_name || msg.sender_name,
    } : null)
  }, [])

  const clearReply = useCallback(() => {
    setReplyToState(null)
  }, [])

  const flagApiMap = {
    is_archived: archiveConversation,
    is_pinned:   pinConversation,
    is_favorite: favoriteConversation,
    is_muted:    muteConversation,
  }

  const toggleConversationFlag = useCallback(async (id, flag) => {
    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, [flag]: !c[flag] } : c))
    )
    try {
      const apiFn = flagApiMap[flag]
      if (apiFn) await apiFn(id)
    } catch {
      setConversations((prev) =>
        prev.map((c) => (c.id === id ? { ...c, [flag]: !c[flag] } : c))
      )
    }
  }, [])

  const removeConversation = useCallback(async (id) => {
    try {
      await deleteConversationApi(id)
    } catch (err) {
      showToast(apiErrorMessage(err, 'Could not delete the chat'), 'error')
      return
    }
    setConversations((prev) => prev.map((c) => c.id === id ? { ...c, is_deleted: true } : c))
    if (activeConvRef.current?.id === id) {
      setActiveConversation(null)
      setMessages([])
    }
  }, [showToast])

  // Drop a conversation from local state immediately without calling the delete API
  const dropConversation = useCallback((id) => {
    setConversations((prev) => prev.filter((c) => c.id !== id))
    if (activeConvRef.current?.id === id) {
      setActiveConversation(null)
      setMessages([])
    }
  }, [])

  const markConversationUnread = useCallback(async (id) => {
    try {
      await markUnreadApi(id)
      setConversations((prev) =>
        prev.map((c) => c.id === id ? { ...c, unread_count: Math.max(1, c.unread_count || 1) } : c)
      )
    } catch (err) {
      showToast(apiErrorMessage(err, 'Could not mark the chat as unread'), 'error')
    }
  }, [showToast])

  const clearConversationMessages = useCallback(async (id) => {
    try {
      await clearMessagesApi(id)
      if (activeConvRef.current?.id === id) {
        setMessages([])
      }
      await loadConversations()
    } catch (err) {
      showToast(apiErrorMessage(err, 'Could not clear the chat'), 'error')
    }
  }, [loadConversations, showToast])

  useEffect(() => {
    if (!socket) return

    const getNotifPrefs = () => {
      try { return JSON.parse(localStorage.getItem('notif_prefs')) || {} } catch { return {} }
    }

    const showBrowserNotif = (msg) => {
      const prefs = getNotifPrefs()
      if (prefs.messageNotifs === false) return
      if (document.hasFocus()) return
      if (Notification.permission !== 'granted') return
      const title = msg.sender_display_name || msg.sender_name || 'New message'
      const body = msg.message_type === 'text' ? (msg.content || '') : `Sent a ${msg.message_type}`
      new Notification(title, { body, icon: '/Icon.png' })
    }

    const onNewMessage = (msg) => {
      if (msg.sender_id !== user?.id) {
        try {
          const conv = conversationsRef.current.find((c) => c.id === msg.conversation_id)
          const isMuted = conv?.is_muted
          const prefs = getNotifPrefs()
          if (!isMuted && prefs.sound !== false) playReceivedSound()
          if (!isMuted) showBrowserNotif(msg)
        } catch {
          // sound and browser notifications are extras: never let them stop a message arriving
        }
      }
      if (msg.client_id) deliveredClientIds.current.add(msg.client_id)
      if (activeConvRef.current?.id === msg.conversation_id) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev
          let next
          const pendingIdx = msg.client_id ? prev.findIndex((m) => m.pending && m.client_id === msg.client_id) : -1
          const uploadingIdx = pendingIdx !== -1 ? pendingIdx : prev.findIndex((m) => m.uploading && m.sender_id === msg.sender_id)
          if (uploadingIdx !== -1) {
            next = [...prev]
            next[uploadingIdx] = msg
          } else {
            next = [...prev, msg]
          }
          const byId = new Map(next.map((m) => [m.id, m]))
          return next.map((m) => enrichMessageReplyMeta(m, byId))
        })
        markReadApi(msg.conversation_id).catch(() => {})
        socket?.emit('mark-read', { conversationId: msg.conversation_id })
      }
      loadConversations()
    }

    const onMessageStatusUpdated = ({ messageIds, status }) => {
      setMessages((prev) =>
        prev.map((m) => messageIds.includes(m.id) ? { ...m, status } : m)
      )
      setConversations((prev) =>
        prev.map((c) =>
          c.last_message_id && messageIds.includes(c.last_message_id)
            ? { ...c, last_message_status: status }
            : c
        )
      )
    }

    const onTyping = ({ conversationId, userId }) => {
      setTypingUsers((prev) => ({ ...prev, [conversationId]: userId }))
    }

    const onStopTyping = ({ conversationId }) => {
      setTypingUsers((prev) => {
        const next = { ...prev }
        delete next[conversationId]
        return next
      })
    }

    const onMessageEdited = ({ messageId, content, edited_at }) => {
      setMessages((prev) =>
        prev.map((m) => m.id === messageId ? { ...m, content, edited_at } : m)
      )
      // The edited message may be a conversation's last message — re-sync the sidebar preview
      // the same way a brand-new message already does, instead of leaving it showing stale text.
      loadConversations()
    }

    const onMessageDeleted = ({ messageId }) => {
      setMessages((prev) =>
        prev.map((m) => m.id === messageId ? { ...m, is_deleted: true, content: null } : m)
      )
      // Same reasoning as onMessageEdited — deleting the last message means some earlier message
      // is now the true last message, and only a fresh fetch knows what that is.
      loadConversations()
    }

    const onReactionUpdated = ({ messageId, reactions }) => {
      setMessages((prev) =>
        prev.map((m) => m.id === messageId ? { ...m, reactions } : m)
      )
    }

    const onPresence = ({ userId, online, lastSeenAt }) => {
      setOnlineUsers((prev) => {
        const next = new Set(prev)
        if (online) next.add(userId)
        else next.delete(userId)
        return next
      })
      if (!online && lastSeenAt) {
        setLastSeenMap((prev) => ({ ...prev, [userId]: lastSeenAt }))
      }
    }

    const onOnlineList = ({ userIds }) => setOnlineUsers(new Set(userIds))

    const onReloadConversations = () => loadConversations()

    // Sent to every one of this user's sessions when any of them reads a conversation, so a
    // desktop tab left open clears its badge for something already read on a phone.
    const onConversationRead = ({ conversationId }) => {
      setConversations((prev) =>
        prev.map((c) => (c.id === conversationId ? { ...c, unread_count: 0 } : c))
      )
    }

    const onConversationRemoved = ({ conversationId }) => {
      setConversations((prev) => prev.filter((c) => c.id !== conversationId))
      if (activeConvRef.current?.id === conversationId) {
        setActiveConversation(null)
        setMessages([])
      }
    }

    socket.on('new-message', onNewMessage)
    socket.on('user-typing', onTyping)
    socket.on('user-stop-typing', onStopTyping)
    socket.on('reaction-updated', onReactionUpdated)
    socket.on('message-edited', onMessageEdited)
    socket.on('message-deleted', onMessageDeleted)
    socket.on('message-status-updated', onMessageStatusUpdated)
    socket.on('user-presence', onPresence)
    socket.on('online-users', onOnlineList)
    socket.on('reload-conversations', onReloadConversations)
    socket.on('conversation-read', onConversationRead)
    socket.on('conversation-removed', onConversationRemoved)
    socket.emit('get-online-users')

    return () => {
      socket.off('new-message', onNewMessage)
      socket.off('user-typing', onTyping)
      socket.off('user-stop-typing', onStopTyping)
      socket.off('reaction-updated', onReactionUpdated)
      socket.off('message-edited', onMessageEdited)
      socket.off('message-deleted', onMessageDeleted)
      socket.off('message-status-updated', onMessageStatusUpdated)
      socket.off('user-presence', onPresence)
      socket.off('online-users', onOnlineList)
      socket.off('reload-conversations', onReloadConversations)
      socket.off('conversation-read', onConversationRead)
      socket.off('conversation-removed', onConversationRemoved)
    }
  }, [socket, loadConversations])

  return (
    <ChatContext.Provider value={{
      conversations, filteredConversations, loadConversations,
      conversationFilter, setConversationFilter,
      activeConversation, openConversation, closeConversation,
      messages, setMessages, loadingMessages,
      loadOlderMessages, loadingOlderMessages, hasMoreMessages,
      jumpRequest, clearJumpRequest, loadUntilMessage,
      sendMessage,
      typingUsers,
      replyTo, setReplyTo, clearReply,
      toggleConversationFlag, removeConversation, dropConversation, clearConversationMessages, markConversationUnread,
      onlineUsers, lastSeenMap,
      messageDrafts,
    }}>
      {children}
    </ChatContext.Provider>
  )
}

export function useChat() {
  return useContext(ChatContext)
}
