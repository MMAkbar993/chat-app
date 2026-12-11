import { Router } from 'express'
import { authMiddleware } from '../middleware/auth.js'
import { requireVerified } from '../middleware/requireVerified.js'
import { listMessages, sendMessage, removeMessage, removeMessageForMe, forwardMessage, toggleReactionHandler, editMessageHandler, messageReadsHandler } from '../controllers/message.controller.js'

export const messageRouter = Router()
messageRouter.use(authMiddleware)

messageRouter.get('/:conversationId/messages', listMessages)
messageRouter.post('/:conversationId/messages', requireVerified, sendMessage)
messageRouter.patch('/messages/:id', requireVerified, editMessageHandler)
messageRouter.get('/messages/:id/reads', messageReadsHandler)
messageRouter.delete('/messages/:id', removeMessage)
messageRouter.delete('/messages/:id/for-me', removeMessageForMe)
messageRouter.post('/messages/:messageId/forward', requireVerified, forwardMessage)
messageRouter.post('/messages/:messageId/reactions', requireVerified, toggleReactionHandler)
