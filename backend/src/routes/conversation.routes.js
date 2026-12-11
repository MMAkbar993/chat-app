import { Router } from 'express'
import { authMiddleware } from '../middleware/auth.js'
import { requireVerified } from '../middleware/requireVerified.js'
import {
  listConversations, getOrCreateDirect, getConversation, markConversationRead, markConversationUnread,
  archiveConversation, pinConversation, favoriteConversation, muteConversation,
  deleteConversation, clearConversation, searchMessagesHandler,
  getPinnedMessageHandler, pinMessage, unpinMessage,
} from '../controllers/conversation.controller.js'

export const conversationRouter = Router()
conversationRouter.use(authMiddleware)

conversationRouter.get('/', listConversations)
// Must come before '/:id' or "search-messages" gets captured as a conversation id.
conversationRouter.get('/search-messages', searchMessagesHandler)
conversationRouter.post('/direct', requireVerified, getOrCreateDirect)
conversationRouter.get('/:id', getConversation)
conversationRouter.patch('/:id/read', markConversationRead)
conversationRouter.patch('/:id/mark-unread', markConversationUnread)
conversationRouter.patch('/:id/archive', archiveConversation)
conversationRouter.patch('/:id/pin', pinConversation)
conversationRouter.patch('/:id/favorite', favoriteConversation)
conversationRouter.patch('/:id/mute', muteConversation)
conversationRouter.get('/:id/pinned-message', getPinnedMessageHandler)
conversationRouter.put('/:id/pinned-message', requireVerified, pinMessage)
conversationRouter.delete('/:id/pinned-message', unpinMessage)
conversationRouter.delete('/:id/messages', clearConversation)
conversationRouter.delete('/:id', deleteConversation)
