const User = require('../models/User')
const Chat = require('../models/Chat')
const { translateMessageText } = require('../utils/messageTranslator')

/**
 * @param {Object} io
 * @param {Object} socket
 * @param {Object} newMessage
 * @param {String} roomId
 * @param {String} message
 * @param {String} originalLanguage
 * @param {Map} translations
 * @param {Object} users
 */
const handleRoomMessage = async (
  io,
  socket,
  newMessage,
  roomId,
  message,
  originalLanguage,
  translations,
  users
) => {
  console.log('[ROOM] Processing room message. Room ID:', roomId)
  newMessage.room = roomId
  newMessage.isGroupMessage = true

  // ---- Scope user lookup to actual room members ----
  // Use Socket.IO's adapter to get only the sockets currently in the room,
  // then resolve their userIds via the in-memory `users` map. This avoids
  // a full-collection User.find() on every room message.
  const memberSocketIds = io.sockets.adapter.rooms.get(roomId) || new Set()
  const memberUserIds = new Set()
  for (const sid of memberSocketIds) {
    const userId = users[sid]?.userId
    if (userId && userId !== socket.user.userId) {
      memberUserIds.add(userId.toString())
    }
  }

  let roomUsers = []
  if (memberUserIds.size > 0) {
    // Only fetch the user docs we actually need
    roomUsers = await User.find({
      _id: { $in: Array.from(memberUserIds) }
    }).select('_id preferredLanguage')
  } else {
    // No one is currently connected to this room besides the sender.
    // Still translate to languages we might need on rehydration — but skip
    // the expensive global User scan; the message will be persisted and any
    // late joiner reads it from the DB.
    console.log('[ROOM] No other connected members; persisting only')
  }

  console.log(
    `[ROOM] Room message from ${socket.user.userId} to ${roomUsers.length} connected members`
  )

  //languages needed for translation
  const uniqueLangs = [
    ...new Set(roomUsers.map(u => u.preferredLanguage || 'en'))
  ]

  // ===== OPTIMIZATION #2: Parallel translation for all unique languages =====
  console.log(
    `[PARALLEL] Translating to ${uniqueLangs.length} unique languages in parallel`
  )

  await Promise.all(
    uniqueLangs.map(async targetLang => {
      if (
        targetLang &&
        targetLang !== originalLanguage &&
        !translations.has(targetLang)
      ) {
        try {
          console.log(
            `[PARALLEL] Translating from ${originalLanguage} to ${targetLang}`
          )
          const translated = await translateMessageText(message, targetLang)
          if (translated) {
            translations.set(targetLang, translated)
            console.log(
              `[PARALLEL] Translation result for ${targetLang}: "${translated}"`
            )
          }
        } catch (err) {
          console.error(`[PARALLEL] Failed to translate to ${targetLang}:`, err)
        }
      }
    })
  )

  newMessage.translations = translations

  try {
    await newMessage.save()
    console.log('[PARALLEL] Room message saved to database:', newMessage._id)
  } catch (err) {
    console.error('[PARALLEL] Failed to save room message:', err)
    socket.emit('error', {
      message: 'Failed to deliver message',
      reason: 'persist_failed'
    })
    return
  }

  const messageToSend = {
    _id: newMessage._id,
    sender: socket.user.userId,
    content: message,
    originalContent: message,
    originalLanguage,
    translations: Object.fromEntries(translations),
    room: roomId,
    isGroupMessage: true,
    timestamp: newMessage.timestamp
  }

  // Single room broadcast to everyone except the sender, then echo back to sender.
  // Falls back to per-user emit if sender's socket is not yet joined to the room.
  if (socket.rooms?.has(roomId)) {
    socket.to(roomId).emit('receiveMessage', messageToSend)
  } else {
    for (const roomUser of roomUsers) {
      const userSocketId = Object.keys(users).find(
        key => users[key].userId === roomUser._id.toString()
      )
      if (userSocketId) {
        io.to(userSocketId).emit('receiveMessage', messageToSend)
      }
    }
  }

  socket.emit('receiveMessage', messageToSend)
}

/**
 * Handle direct messages
 * @param {Object} io - Socket.IO instance
 * @param {Object} socket - Socket connection
 * @param {Object} newMessage - New message object
 * @param {String} receiverId - Receiver ID
 * @param {String} message - Original message
 * @param {String} originalLanguage - Original language
 * @param {Map} translations - Translations map
 * @param {Object} users - Active users object
 */
const handleDirectMessage = async (
  io,
  socket,
  newMessage,
  receiverId,
  message,
  originalLanguage,
  translations,
  users
) => {
  console.log('[PARALLEL] Processing direct message. Receiver ID:', receiverId)

  // ===== OPTIMIZATION #2: Parallel DB lookup and socket ID search =====
  const [receiver, receiverSocketId] = await Promise.all([
    // Parallel operation 1: Get receiver from database
    User.findById(receiverId).select('preferredLanguage'),
    // Parallel operation 2: Find receiver's socket ID (synchronous but wrapped for consistency)
    Promise.resolve(
      Object.keys(users).find(key => users[key].userId === receiverId)
    )
  ])

  if (!receiver) {
    console.error('Receiver not found:', receiverId)
    socket.emit('error', { message: 'Receiver not found' })
    return
  }

  const receiverLang = receiver.preferredLanguage || 'en'
  console.log(
    `[PARALLEL] Direct message from ${socket.user.userId} to ${receiverId}. Original: ${originalLanguage}, receiver: ${receiverLang}`
  )

  // ===== OPTIMIZATION #2: Parallel translation and message preparation =====
  // Translate message if receiver uses a different language
  let translationPromise = Promise.resolve(null)

  if (receiverLang !== originalLanguage) {
    console.log(
      `[PARALLEL] Starting translation from ${originalLanguage} to ${receiverLang}`
    )
    translationPromise = translateMessageText(message, receiverLang)
      .then(translated => {
        if (translated) {
          translations.set(receiverLang, translated)
          console.log(`[PARALLEL] Translation completed: "${translated}"`)
        }
        return translated
      })
      .catch(err => {
        console.error(`[PARALLEL] Failed to translate to ${receiverLang}:`, err)
        return null
      })
  }

  // Wait for translation to complete before saving
  await translationPromise

  newMessage.receiver = receiverId
  newMessage.translations = translations

  try {
    await newMessage.save()
    console.log('[PARALLEL] Message saved to database:', newMessage._id)
  } catch (err) {
    console.error('[PARALLEL] Failed to save message:', err)
    socket.emit('error', {
      message: 'Failed to deliver message',
      reason: 'persist_failed'
    })
    return
  }

  // Message object for sending (use optimistic _id from newMessage)
  const messageToSend = {
    _id: newMessage._id,
    sender: socket.user.userId,
    receiver: receiverId,
    content: message,
    originalContent: message,
    originalLanguage,
    translations: Object.fromEntries(translations),
    timestamp: newMessage.timestamp
  }

  // Send to receiver if online (don't wait for DB save)
  if (receiverSocketId) {
    console.log(
      '[PARALLEL] Sending message to online receiver:',
      receiverSocketId
    )
    io.to(receiverSocketId).emit('receiveMessage', messageToSend)
  } else {
    console.log(
      '[PARALLEL] Receiver offline, message will be delivered when they reconnect'
    )
  }

  // Send back to sender
  socket.emit('receiveMessage', {
    ...messageToSend,
    content: message // Sender sees original message
  })
}

/**
 * Handle messaging functionality
 * @param {Object} io - Socket.IO instance
 * @param {Object} socket - Socket connection
 * @param {Object} users - Active users object
 */
const handleMessaging = (io, socket, users) => {
  // Handle text messages
  socket.on('sendMessage', async data => {
    try {
      console.log('Received message data:', data)
      const { message, roomId, receiverId } = data

      if (!socket.user) {
        console.error(
          'Message received from unauthenticated socket:',
          socket.id
        )
        socket.emit('error', { message: 'Authentication required' })
        return
      }

      // Ensure message is not undefined or null
      if (!message) {
        console.error('Empty message received from user:', socket.user.userId)
        socket.emit('error', { message: 'Message content is required' })
        return
      }

      // Get sender's preferred language
      const sender = await User.findById(socket.user.userId)
      if (!sender) {
        console.error('Sender not found in database:', socket.user.userId)
        socket.emit('error', { message: 'User not found' })
        return
      }

      const originalLanguage = sender.preferredLanguage || 'en'
      console.log('Sender language:', originalLanguage)

      // Create translations map
      const translations = new Map()
      translations.set(originalLanguage, message) // Store original message in its language

      // Create a new chat message in the database
      const newMessage = new Chat({
        sender: socket.user.userId,
        originalContent: message,
        content: message,
        originalLanguage,
        timestamp: new Date(),
        translations: translations
      })

      if (roomId) {
        await handleRoomMessage(
          io,
          socket,
          newMessage,
          roomId,
          message,
          originalLanguage,
          translations,
          users
        )
      } else if (receiverId) {
        await handleDirectMessage(
          io,
          socket,
          newMessage,
          receiverId,
          message,
          originalLanguage,
          translations,
          users
        )
      }
    } catch (error) {
      console.error('Error processing message:', error)
      socket.emit('error', { message: 'Failed to send message' })
    }
  })
}

module.exports = {
  handleMessaging,
  handleRoomMessage,
  handleDirectMessage
}
