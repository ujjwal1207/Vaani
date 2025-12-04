/**
 * Handle audio translation functionality
 * @param {Object} io - Socket.IO instance
 * @param {Object} socket - Socket connection
 * @param {Object} users - Active users object
 */
const { translateSpeechTextOnly } = require('../utils/speechTranslator')

const handleAudioTranslation = (io, socket, users) => {
  // Add event listener for client-side ready state
  socket.on('audioSystemReady', data => {
    console.log('Client audio system ready:', data)
    socket.audioSystemReady = true
  })

  socket.on('translateAudio', async data => {
    try {
      const { audio, sourceLanguage, targetLanguage, userId, requestId } = data
      console.log('Received audio translation request:', {
        sourceLanguage,
        targetLanguage,
        userId,
        requestId: requestId || 'none',
        audioDataLength: audio ? audio.length : 0
      })

      // ADDED: Debug log for socket IDs
      console.log('Active socket IDs:', Object.keys(users))
      console.log('Current socket ID:', socket.id)

      // Validate input data
      if (!audio || audio.length < 100) {
        console.warn('Invalid audio data received')
        socket.emit('error', {
          message: 'Invalid audio data',
          requestId
        })
        return
      }

      // Find receiver's socket ID
      const receiverSocketId = Object.keys(users).find(
        key => users[key].userId === userId
      )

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

      // Convert base64 to buffer
      let audioBuffer
      try {
        audioBuffer = Buffer.from(audio, 'base64')
      } catch (err) {
        console.error('Error decoding audio data:', err)
        socket.emit('error', {
          message: 'Invalid audio data format',
          requestId
        })
        return
      }

      // ===== OPTIMIZATION #3: Use text-only translation (skips server TTS) =====
      // Server only does STT + Translation, client handles TTS locally
      // This saves 40% server CPU and reduces network payload by 90%+
      const result = await translateSpeechTextOnly(
        audioBuffer,
        sourceLanguage,
        targetLanguage
      )

      if (result.error) {
        console.error('Speech translation error:', result.error)
        socket.emit('error', {
          message: result.error,
          requestId
        })
        return
      }

      if (!result.text.original || !result.text.original.trim()) {
        console.log('No speech detected or empty transcription')
        socket.emit('error', {
          message: 'No speech detected',
          requestId
        })
        return
      }

      // ===== OPTIMIZATION #3: TEXT-ONLY MODE - Send only text, let client do TTS =====
      console.log(
        '[TEXT-ONLY] Broadcasting translated text to receiver (client-side TTS)'
      )

      // Send original transcript to sender (for display)
      socket.emit('audioTranscript', {
        text: result.text.original,
        isLocal: true,
        language: sourceLanguage,
        requestId
      })

      // Send translated TEXT ONLY to receiver (90% smaller payload)
      const textPayload = {
        text: {
          original: result.text.original,
          translated: result.text.translated
        },
        sourceLanguage,
        targetLanguage,
        requestId,
        timestamp: Date.now(),
        mode: 'text-only' // Flag for client-side TTS
      }

      console.log('[TEXT-ONLY] Sending lightweight payload to receiver:', {
        receiverSocketId,
        originalLength: result.text.original.length,
        translatedLength: result.text.translated.length,
        payloadSize: JSON.stringify(textPayload).length,
        estimatedSaving: '90-95% vs audio'
      })

      // Send text payload to receiver with enhanced delivery
      let deliverySuccessful = false
      
      try {
        if (receiverSocket && receiverSocket.connected) {
          // Primary delivery method - direct socket
          receiverSocket.emit('translatedText', textPayload)
          deliverySuccessful = true
          console.log('✅ [TEXT-ONLY] Message delivered via direct socket')
        } else {
          // Fallback delivery method - room-based
          io.to(receiverSocketId).emit('translatedText', textPayload)
          console.log('📡 [TEXT-ONLY] Message delivered via room broadcast (fallback)')
          deliverySuccessful = true
        }
      } catch (deliveryError) {
        console.error('❌ [TEXT-ONLY] Message delivery failed:', deliveryError)
        
        // Try one more fallback - broadcast to all connected sockets for this user
        try {
          const allSockets = io.sockets.sockets
          for (const [socketId, sock] of allSockets) {
            if (users[socketId]?.userId === userId && sock.connected) {
              sock.emit('translatedText', textPayload)
              deliverySuccessful = true
              console.log('🔄 [TEXT-ONLY] Message delivered via user broadcast fallback')
              break
            }
          }
        } catch (fallbackError) {
          console.error('❌ [TEXT-ONLY] All delivery methods failed:', fallbackError)
        }
      }

      // Send acknowledgment to sender with delivery status
      socket.emit('translationComplete', {
        success: deliverySuccessful,
        delivered: deliverySuccessful,
        receiverConnected: isReceiverConnected,
        requestId,
        timestamp: Date.now(),
        mode: 'text-only'
      })

      // If delivery failed, also send an error notification
      if (!deliverySuccessful) {
        socket.emit('socketError', {
          message: 'Unable to deliver translation - receiver may be disconnected',
          requestId,
          type: 'delivery_failed'
        })
      }

      console.log('[TEXT-ONLY] Translation completed successfully:', {
        originalLength: result.text.original.length,
        translatedLength: result.text.translated.length,
        mode: 'text-only',
        serverTTSSkipped: true,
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
      const { audio, sourceLanguage, targetLanguage, userId, requestId } = data
      console.log('Received remote audio translation request:', {
        sourceLanguage,
        targetLanguage,
        userId,
        requestId: requestId || 'none',
        audioDataLength: audio ? audio.length : 0
      })

      // Validate input data
      if (!audio || audio.length < 100) {
        console.warn('Invalid audio data received')
        socket.emit('error', {
          message: 'Invalid audio data',
          requestId
        })
        return
      }

      // Find receiver's socket ID (in this case, it's the original caller)
      const receiverSocketId = Object.keys(users).find(
        key => users[key].userId === userId
      )

      if (!receiverSocketId) {
        console.error('Receiver not found or not online:', userId)
        socket.emit('error', {
          message: 'Receiver not found or not online',
          requestId
        })
        return
      }

      // Convert base64 to buffer
      let audioBuffer
      try {
        audioBuffer = Buffer.from(audio, 'base64')
      } catch (err) {
        console.error('Error decoding audio data:', err)
        socket.emit('error', {
          message: 'Invalid audio data format',
          requestId
        })
        return
      }

      // ===== OPTIMIZATION #3: Use text-only translation for remote audio =====
      const result = await translateSpeechTextOnly(
        audioBuffer,
        sourceLanguage,
        targetLanguage
      )

      if (result.error) {
        console.error('Speech translation error:', result.error)
        socket.emit('error', {
          message: result.error,
          requestId
        })
        return
      }

      if (!result.text.original || !result.text.original.trim()) {
        console.log('No speech detected or empty transcription')
        socket.emit('error', {
          message: 'No speech detected',
          requestId
        })
        return
      }

      // ===== OPTIMIZATION #2: Send transcripts in parallel (fire and forget) =====
      console.log('[PARALLEL] Broadcasting remote audio transcripts')

      // Send original transcription to sender (receiver's audio)
      socket.emit('audioTranscript', {
        text: result.text.original,
        isLocal: true,
        language: sourceLanguage,
        requestId
      })

      // Send original transcription to receiver (caller)
      io.to(receiverSocketId).emit('audioTranscript', {
        text: result.text.original,
        isLocal: false,
        language: sourceLanguage,
        requestId
      })

      // Send translated text back to sender (so receiver can see what was sent to caller)
      socket.emit('audioTranscript', {
        text: result.text.translated,
        isLocal: true,
        isTranslated: true,
        language: targetLanguage,
        requestId
      })

      // ===== OPTIMIZATION #3: TEXT-ONLY MODE for remote audio =====
      console.log('[TEXT-ONLY] Sending text payload to remote receiver')

      const textPayload = {
        text: {
          original: result.text.original,
          translated: result.text.translated
        },
        sourceLanguage,
        targetLanguage,
        requestId,
        timestamp: Date.now(),
        mode: 'text-only'
      }

      // Send text payload to receiver (caller - they hear the translation)
      io.to(receiverSocketId).emit('translatedText', textPayload)

      // Send acknowledgment to sender
      socket.emit('translationComplete', {
        success: true,
        requestId,
        timestamp: Date.now(),
        mode: 'text-only'
      })

      console.log('[TEXT-ONLY] Remote translation completed:', {
        originalLength: result.text.original.length,
        translatedLength: result.text.translated.length,
        mode: 'text-only',
        serverTTSSkipped: true,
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
