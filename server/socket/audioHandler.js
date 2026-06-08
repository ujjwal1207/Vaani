/**
 * Handle audio translation functionality
 * @param {Object} io - Socket.IO instance
 * @param {Object} socket - Socket connection
 * @param {Object} users - Active users object
 */
const {
  translateSpeech,
  translateSpeechTextOnly
} = require('../utils/speechTranslator')

const getAudioByteLength = audio => {
  if (!audio) return 0
  if (Buffer.isBuffer(audio)) return audio.length
  if (audio instanceof ArrayBuffer) return audio.byteLength
  if (ArrayBuffer.isView(audio)) return audio.byteLength
  if (typeof audio === 'string') return audio.length
  if (audio.type === 'Buffer' && Array.isArray(audio.data)) return audio.data.length
  return 0
}

const normalizeIncomingAudio = audio => {
  if (!audio) return null

  try {
    if (Buffer.isBuffer(audio)) return audio
    if (audio instanceof ArrayBuffer) return Buffer.from(audio)
    if (ArrayBuffer.isView(audio)) {
      return Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength)
    }
    if (typeof audio === 'string') return Buffer.from(audio, 'base64')
    if (audio.type === 'Buffer' && Array.isArray(audio.data)) {
      return Buffer.from(audio.data)
    }
    return null
  } catch (err) {
    console.error('Failed to normalize incoming audio payload:', err)
    return null
  }
}

const isNoSpeechError = errorMessage => {
  const message = String(errorMessage || '').toLowerCase()
  return message.includes('no speech detected') || message.includes('empty transcription')
}

const receiverSupportsTargetTTS = (receiverSocket, targetLanguage) => {
  if (!receiverSocket) return false
  if (receiverSocket.supportsClientTTS === false) return false

  const targetPrefix = String(targetLanguage || 'en').toLowerCase().split('-')[0]
  const supportedPrefixes = receiverSocket.supportedTTSLanguagePrefixes

  if (Array.isArray(supportedPrefixes) && supportedPrefixes.length > 0) {
    return supportedPrefixes.includes(targetPrefix)
  }

  // For older clients that don't report language support yet.
  if (typeof receiverSocket.supportsTargetLanguageTTS === 'boolean') {
    return receiverSocket.supportsTargetLanguageTTS
  }

  return true
}

const runTranslationPipeline = async ({
  audioBuffer,
  sourceLanguage,
  targetLanguage,
  candidateLanguages,
  deliveryMode,
  supportsClientTTS,
  allowServerTTSFallback
}) => {
  const preferTextOnly = deliveryMode !== 'server-tts-audio'
  const canClientSpeak = supportsClientTTS !== false
  const allowFallback = allowServerTTSFallback !== false

  if (preferTextOnly) {
    const textOnlyResult = await translateSpeechTextOnly(
      audioBuffer,
      sourceLanguage,
      targetLanguage,
      candidateLanguages
    )

    if (textOnlyResult.text?.original) {
      if (!canClientSpeak && allowFallback) {
        const fallbackAudioResult = await translateSpeech(
          audioBuffer,
          sourceLanguage,
          targetLanguage,
          candidateLanguages
        )
        if (fallbackAudioResult.audio) {
          return fallbackAudioResult
        }
      }
      return textOnlyResult
    }

    if (!allowFallback) {
      return textOnlyResult
    }
  }

  return translateSpeech(
    audioBuffer,
    sourceLanguage,
    targetLanguage,
    candidateLanguages
  )
}

const findSocketIdByUserId = (users, userId) => {
  if (!userId) return null
  for (const socketId of Object.keys(users)) {
    if (users[socketId]?.userId === userId) return socketId
  }
  return null
}

const emitToUserSockets = (io, users, userId, eventName, payload) => {
  let deliveredCount = 0
  Object.keys(users).forEach(socketId => {
    if (users[socketId]?.userId === userId) {
      const targetSocket = io.sockets.sockets.get(socketId)
      if (targetSocket && targetSocket.connected) {
        targetSocket.emit(eventName, payload)
        deliveredCount += 1
      }
    }
  })
  return deliveredCount
}

const handleAudioTranslation = (io, socket, users) => {
  // Add event listener for client-side ready state
  socket.on('audioSystemReady', data => {
    console.log('Client audio system ready:', data)
    socket.audioSystemReady = true
    socket.supportsClientTTS = data?.supportsClientTTS !== false
    socket.supportsTargetLanguageTTS = data?.supportsTargetLanguageTTS !== false
    socket.supportedTTSLanguagePrefixes = Array.isArray(data?.supportedTTSLanguagePrefixes)
      ? data.supportedTTSLanguagePrefixes
          .map(lang => String(lang || '').toLowerCase())
          .filter(Boolean)
      : []
  })

  socket.on('translateAudio', async data => {
    try {
      const {
        audio,
        sourceLanguage,
        sourceLanguageHint,
        targetLanguage,
        candidateLanguages,
        userId,
        requestId,
        deliveryMode,
        supportsClientTTS,
        allowServerTTSFallback
      } = data
      console.log('Received audio translation request:', {
        sourceLanguage,
        targetLanguage,
        userId,
        requestId: requestId || 'none',
        audioDataLength: getAudioByteLength(audio),
        deliveryMode: deliveryMode || 'text-only',
        supportsClientTTS: supportsClientTTS !== false
      })

      // ADDED: Debug log for socket IDs
      console.log('Active socket IDs:', Object.keys(users))
      console.log('Current socket ID:', socket.id)

      // Validate input data
      if (!audio || getAudioByteLength(audio) < 100) {
        console.warn('Invalid audio data received')
        socket.emit('error', {
          message: 'Invalid audio data',
          requestId
        })
        return
      }

      // Find receiver's socket ID
      const receiverSocketId = findSocketIdByUserId(users, userId)

      if (!receiverSocketId) {
        console.error('Receiver not found or not online socket:', userId)
        socket.emit('error', {
          message: 'Receiver not found or not online',
          requestId
        })
        return
      }

      // Check if receiver is actually connected
      const receiverSocket = io.sockets.sockets.get(receiverSocketId)
      const isReceiverConnected = !!receiverSocket && receiverSocket.connected
      
      // ADDED: Enhanced debug log for receiver info
      console.log('Receiver connection status:', {
        receiverSocketId,
        receiverUserId: users[receiverSocketId]?.userId,
        socketExists: !!receiverSocket,
        socketConnected: receiverSocket?.connected || false,
        isReceiverConnected,
        audioSystemReady: receiverSocket?.audioSystemReady || false
      })

      // If receiver is not properly connected, try to notify sender and attempt delivery anyway
      if (!isReceiverConnected) {
        console.warn('⚠️ Receiver socket not connected, attempting alternative delivery')
        
        // Notify sender about connection issue
        socket.emit('socketError', {
          message: 'Receiver may have connection issues, attempting delivery...',
          requestId,
          type: 'receiver_connection_warning'
        })
      }

      // Check if receiver's audio system is ready (but don't fail if not - just warn)
      const isReceiverReady = receiverSocket && receiverSocket.audioSystemReady === true
      
      if (!isReceiverReady && isReceiverConnected) {
        console.log('⚠️ Receiver audio system not ready, sending anyway (client will handle)')
      }

      const audioBuffer = normalizeIncomingAudio(audio)
      if (!audioBuffer || audioBuffer.length < 100) {
        console.error('Error decoding audio data payload')
        socket.emit('error', {
          message: 'Invalid audio data format',
          requestId
        })
        return
      }

      const result = await runTranslationPipeline({
        audioBuffer,
        sourceLanguage,
        targetLanguage,
        candidateLanguages: Array.from(
          new Set([
            sourceLanguageHint,
            ...(Array.isArray(candidateLanguages) ? candidateLanguages : [])
          ].filter(Boolean))
        ),
        deliveryMode,
        supportsClientTTS:
          receiverSupportsTargetTTS(receiverSocket, targetLanguage) &&
          supportsClientTTS !== false,
        allowServerTTSFallback
      })

      if (result.error && !result.text?.original) {
        if (isNoSpeechError(result.error)) {
          socket.emit('translationComplete', {
            success: true,
            delivered: false,
            receiverConnected: isReceiverConnected,
            requestId,
            timestamp: Date.now(),
            mode: 'no-speech',
            noSpeech: true
          })
          return
        }
        console.error('Speech translation error:', result.error)
        socket.emit('error', {
          message: result.error,
          requestId
        })
        return
      }

      if (!result.text.original || !result.text.original.trim()) {
        console.log('No speech detected or empty transcription')
        socket.emit('translationComplete', {
          success: true,
          delivered: false,
          receiverConnected: isReceiverConnected,
          requestId,
          timestamp: Date.now(),
          mode: 'no-speech',
          noSpeech: true
        })
        return
      }

      const textPayload = {
        text: {
          original: result.text.original,
          translated: result.text.translated
        },
        sourceLanguage,
        targetLanguage,
        requestId,
        timestamp: Date.now(),
        mode: result.audio ? 'server-tts-audio' : 'text-only-fallback'
      }

      // Send transcript caption to receiver for overlay visibility.
      emitToUserSockets(io, users, userId, 'audioTranscript', {
        text: result.text.original,
        isLocal: false,
        language: sourceLanguage,
        requestId
      })

      let deliveredCount = 0
      if (result.audio) {
        const audioPayload = {
          ...textPayload,
          audio: result.audio.toString('base64')
        }
        deliveredCount = emitToUserSockets(
          io,
          users,
          userId,
          'translatedAudio',
          audioPayload
        )
      } else {
        deliveredCount = emitToUserSockets(
          io,
          users,
          userId,
          'translatedText',
          textPayload
        )
      }
      const deliverySuccessful = deliveredCount > 0

      // Send acknowledgment to sender with delivery status
      socket.emit('translationComplete', {
        success: deliverySuccessful,
        delivered: deliverySuccessful,
        receiverConnected: isReceiverConnected,
        requestId,
        timestamp: Date.now(),
        mode: result.audio ? 'server-tts-audio' : 'text-only-fallback'
      })

      // If delivery failed, also send an error notification
      if (!deliverySuccessful) {
        socket.emit('socketError', {
          message: 'Unable to deliver translation - receiver may be disconnected',
          requestId,
          type: 'delivery_failed'
        })
      }

      console.log('[HYBRID] Translation completed successfully:', {
        originalLength: result.text.original.length,
        translatedLength: result.text.translated.length,
        mode: result.audio ? 'server-tts-audio' : 'text-only-fallback',
        serverTTSUsed: !!result.audio,
        fallbackReason: result.audio ? undefined : result.error || null,
        requestId
      })
    } catch (error) {
      console.error('Error in translateAudio handler:', error)
      socket.emit('error', {
        message: 'Translation failed: ' + (error.message || 'Unknown error'),
        requestId: data?.requestId
      })
    }
  })

  // Add handler for remote audio translation
  socket.on('translateRemoteAudio', async data => {
    try {
      const {
        audio,
        sourceLanguage,
        sourceLanguageHint,
        targetLanguage,
        candidateLanguages,
        userId,
        requestId,
        deliveryMode,
        supportsClientTTS,
        allowServerTTSFallback
      } = data
      console.log('Received remote audio translation request:', {
        sourceLanguage,
        targetLanguage,
        userId,
        requestId: requestId || 'none',
        audioDataLength: getAudioByteLength(audio),
        deliveryMode: deliveryMode || 'text-only',
        supportsClientTTS: supportsClientTTS !== false
      })

      // Validate input data
      if (!audio || getAudioByteLength(audio) < 100) {
        console.warn('Invalid audio data received')
        socket.emit('error', {
          message: 'Invalid audio data',
          requestId
        })
        return
      }

      // Find receiver's socket ID (in this case, it's the original caller)
      const receiverSocketId = findSocketIdByUserId(users, userId)

      if (!receiverSocketId) {
        console.error('Receiver not found or not online:', userId)
        socket.emit('error', {
          message: 'Receiver not found or not online',
          requestId
        })
        return
      }

      const audioBuffer = normalizeIncomingAudio(audio)
      if (!audioBuffer || audioBuffer.length < 100) {
        console.error('Error decoding audio data payload')
        socket.emit('error', {
          message: 'Invalid audio data format',
          requestId
        })
        return
      }

      const result = await runTranslationPipeline({
        audioBuffer,
        sourceLanguage,
        targetLanguage,
        candidateLanguages: Array.from(
          new Set([
            sourceLanguageHint,
            ...(Array.isArray(candidateLanguages) ? candidateLanguages : [])
          ].filter(Boolean))
        ),
        deliveryMode,
        supportsClientTTS:
          receiverSupportsTargetTTS(
            io.sockets.sockets.get(receiverSocketId),
            targetLanguage
          ) && supportsClientTTS !== false,
        allowServerTTSFallback
      })

      if (result.error && !result.text?.original) {
        if (isNoSpeechError(result.error)) {
          socket.emit('translationComplete', {
            success: true,
            requestId,
            timestamp: Date.now(),
            mode: 'no-speech',
            noSpeech: true
          })
          return
        }
        console.error('Speech translation error:', result.error)
        socket.emit('error', {
          message: result.error,
          requestId
        })
        return
      }

      if (!result.text.original || !result.text.original.trim()) {
        console.log('No speech detected or empty transcription')
        socket.emit('translationComplete', {
          success: true,
          requestId,
          timestamp: Date.now(),
          mode: 'no-speech',
          noSpeech: true
        })
        return
      }

      // ===== OPTIMIZATION #2: Send transcripts in parallel (fire and forget) =====
      console.log('[PARALLEL] Broadcasting remote audio transcripts')

      // Send original transcription to receiver (caller)
      emitToUserSockets(io, users, userId, 'audioTranscript', {
        text: result.text.original,
        isLocal: false,
        language: sourceLanguage,
        requestId
      })

      const textPayload = {
        text: {
          original: result.text.original,
          translated: result.text.translated
        },
        sourceLanguage,
        targetLanguage,
        requestId,
        timestamp: Date.now(),
        mode: result.audio ? 'server-tts-audio' : 'text-only-fallback'
      }

      if (result.audio) {
        emitToUserSockets(io, users, userId, 'translatedAudio', {
          ...textPayload,
          audio: result.audio.toString('base64')
        })
      } else {
        emitToUserSockets(io, users, userId, 'translatedText', textPayload)
      }

      // Send acknowledgment to sender
      socket.emit('translationComplete', {
        success: true,
        requestId,
        timestamp: Date.now(),
        mode: result.audio ? 'server-tts-audio' : 'text-only-fallback'
      })

      console.log('[HYBRID] Remote translation completed:', {
        originalLength: result.text.original.length,
        translatedLength: result.text.translated.length,
        mode: result.audio ? 'server-tts-audio' : 'text-only-fallback',
        serverTTSUsed: !!result.audio,
        fallbackReason: result.audio ? undefined : result.error || null,
        requestId
      })
    } catch (error) {
      console.error('Error in translateRemoteAudio handler:', error)
      socket.emit('error', {
        message: 'Translation failed: ' + (error.message || 'Unknown error'),
        requestId: data?.requestId
      })
    }
  })

  // Add a ping/pong mechanism to check client audio system readiness
  socket.on('pingAudioSystem', () => {
    socket.emit('pongAudioSystem', { timestamp: Date.now() })
  })
}

module.exports = handleAudioTranslation
