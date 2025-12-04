import { useState, useEffect, useRef } from 'react'
import {
  createOptimizedAudioContext,
  hasSound,
  convertToInt16,
  createWavBuffer,
  convertToBase64
} from '../utils/audioProcessing'
import AudioMixer from '../services/AudioMixer'

/**
 * Custom hook for audio processing in calls with optimized TTS queue
 */
const useAudioProcessing = (
  localStream,
  remoteStream,
  socket,
  selectedUser,
  currentLanguage
) => {
  const [transcribedText, setTranscribedText] = useState('')
  const [translatedText, setTranslatedText] = useState('')
  const [localTranscript, setLocalTranscript] = useState('')
  const [remoteTranscript, setRemoteTranscript] = useState('')
  const [isRemoteAudioProcessing, setIsRemoteAudioProcessing] = useState(false)
  const [callParticipant, setCallParticipant] = useState(null)

  // Audio processing refs
  const audioContextRef = useRef(null)
  const sourceNodeRef = useRef(null)
  const processorNodeRef = useRef(null)
  const remoteSourceNodeRef = useRef(null)
  const remoteAudioProcessorRef = useRef(null)
  const audioMixerRef = useRef(null)

  // Audio playback queue system
  const audioQueueRef = useRef([])
  const isPlayingRef = useRef(false)

  // TTS deduplication and queue management (persistent across re-renders)
  const processedRequestsRef = useRef(new Set())
  const currentUtteranceRef = useRef(null)
  const ttsQueueRef = useRef([])
  const isSpeakingRef = useRef(false)

  // Track processed audio to prevent duplicates
  const processedAudioIdsRef = useRef(new Set())

  // TTS Health Check
  useEffect(() => {
    const checkTTSHealth = () => {
      if ('speechSynthesis' in window) {
        const synth = window.speechSynthesis
        const voices = synth.getVoices()
        
        if (voices.length === 0) {
          synth.addEventListener('voiceschanged', () => {
            console.log(`TTS: ${synth.getVoices().length} voices loaded`)
          }, { once: true })
        }
      } else {
        console.error('Speech Synthesis API not available')
      }
    }
    
    checkTTSHealth()
  }, [])

  // Initialize AudioMixer for translated speech playback
  useEffect(() => {
    audioMixerRef.current = new AudioMixer()

    // Inform server that audio system is ready
    if (socket?.connected) {
      socket.emit('audioSystemReady', { ready: true })
    }

    // Create a function to unlock audio context on user interaction
    const unlockAudio = async () => {
      try {
        if (audioMixerRef.current) {
          await audioMixerRef.current.ensureAudioContextActive()
        }
      } catch (err) {
        console.warn('Error unlocking audio context:', err)
      }
    }

    // Add event listeners to unlock audio on user interaction
    document.addEventListener('click', unlockAudio, { once: true })
    document.addEventListener('touchstart', unlockAudio, { once: true })
    document.addEventListener('keydown', unlockAudio, { once: true })

    return () => {
      // Clean up event listeners
      document.removeEventListener('click', unlockAudio)
      document.removeEventListener('touchstart', unlockAudio)
      document.removeEventListener('keydown', unlockAudio)

      if (audioMixerRef.current) {
        audioMixerRef.current.close()
      }
    }
  }, [socket])

  // Audio queue processor
  const processAudioQueue = async () => {
    if (isPlayingRef.current || audioQueueRef.current.length === 0) return

    try {
      isPlayingRef.current = true
      const nextAudio = audioQueueRef.current.shift()

      // Show audio notification
      const audioNotification = document.createElement('div')
      audioNotification.textContent = '🔊 Playing translated audio...'
      audioNotification.style.position = 'fixed'
      audioNotification.style.top = '20px'
      audioNotification.style.left = '50%'
      audioNotification.style.transform = 'translateX(-50%)'
      audioNotification.style.backgroundColor = 'rgba(0,0,0,0.7)'
      audioNotification.style.color = 'white'
      audioNotification.style.padding = '10px 20px'
      audioNotification.style.borderRadius = '20px'
      audioNotification.style.zIndex = '9999'
      document.body.appendChild(audioNotification)

      console.log(
        `Playing audio ${audioQueueRef.current.length + 1} from queue (${
          audioQueueRef.current.length
        } remaining)`
      )

      try {
        // Ensure audio context is active
        await audioMixerRef.current.ensureAudioContextActive()
        await audioMixerRef.current.playTranslatedAudio(nextAudio)

      } catch (error) {
        console.error('Primary playback failed, trying fallback:', error)

        try {
          // Fallback to Audio element
          const audioElement = new Audio(`data:audio/wav;base64,${nextAudio}`)
          const playPromise = audioElement.play()

          await playPromise

        } catch (fallbackError) {
          console.error('❌ All playback methods failed:', fallbackError)
        }
      } finally {
        // Remove notification
        if (document.body.contains(audioNotification)) {
          document.body.removeChild(audioNotification)
        }

        // Small delay before processing next item to ensure smooth transitions
        setTimeout(() => {
          isPlayingRef.current = false
          processAudioQueue() // Process next audio in queue
        }, 500)
      }
    } catch (error) {
      console.error('Error in processAudioQueue:', error)
      isPlayingRef.current = false
      processAudioQueue() // Try next item in queue
    }
  }

  // Helper function to add audio to queue and start processing
  // Add a generateAudioId function to create a unique identifier for audio data
  const generateAudioId = (audioData, requestId) => {
    // Use requestId if available, otherwise use a hash of the first few bytes of audio data
    if (requestId) return requestId

    // Simple hash function for audio data
    let hash = 0
    const sample = audioData.substring(0, 100) // Use first 100 chars of base64
    for (let i = 0; i < sample.length; i++) {
      hash = (hash << 5) - hash + sample.charCodeAt(i)
      hash |= 0 // Convert to 32bit integer
    }
    return `audio-${Date.now()}-${hash}`
  }

  // Modified queueAudio function to prevent duplicates
  const queueAudio = (audioData, requestId) => {
    // Generate an ID for this audio
    const audioId = generateAudioId(audioData, requestId)

    // Check if we've already processed this audio
    if (processedAudioIdsRef.current.has(audioId)) {

      return
    }

    // Add to processed set
    processedAudioIdsRef.current.add(audioId)

    // Limit the size of the set to prevent memory leaks
    if (processedAudioIdsRef.current.size > 100) {
      const oldestId = Array.from(processedAudioIdsRef.current)[0]
      processedAudioIdsRef.current.delete(oldestId)
    }

    // Add to queue
    audioQueueRef.current.push(audioData)
    console.log(
      `Added audio to queue (queue length: ${audioQueueRef.current.length}, ID: ${audioId})`
    )

    // Start processing queue if not already playing
    if (!isPlayingRef.current) {
      processAudioQueue()
    }
  }

  // Helper function to get the correct target user (either selectedUser or callParticipant)
  const getTargetUser = () => {
    return callParticipant || selectedUser
  }

  // Request participant info from server when mounted
  useEffect(() => {
    if (!socket?.connected || !selectedUser?.id) return

    socket.emit('getCallParticipantInfo', { userId: selectedUser.id })
  }, [socket, selectedUser])

  // Initialize audio processing for local and remote streams
  useEffect(() => {
    if (!localStream || !remoteStream || !socket?.connected) return

    setupAudioProcessing()
    setupRemoteAudioProcessing()

    return () => {
      cleanupAudioProcessing()
      cleanupRemoteAudioProcessing()
    }
  }, [localStream, remoteStream, socket, callParticipant, currentLanguage])

  // Audio processing setup for local stream
  const setupAudioProcessing = async () => {
    try {
      // Initialize audio context
      audioContextRef.current = createOptimizedAudioContext()
      const audioTrack = localStream.getAudioTracks()[0]

      if (!audioTrack) {
        console.error('No audio track found')
        return
      }

      sourceNodeRef.current = audioContextRef.current.createMediaStreamSource(
        new MediaStream([audioTrack])
      )

      setupScriptProcessor()
    } catch (error) {
      console.error('Audio processing setup failed:', error)
    }
  }

  // Script processor for local audio
  const setupScriptProcessor = () => {
    processorNodeRef.current = audioContextRef.current.createScriptProcessor(
      8192,
      1,
      1
    )
    let audioBuffer = new Float32Array()
    let lastProcessingTime = Date.now()
    let isProcessing = false

    processorNodeRef.current.onaudioprocess = e => {
      // Skip if muted or already processing
      if (!socket?.connected || isProcessing) return

      const inputData = e.inputBuffer.getChannelData(0)
      const newBuffer = new Float32Array(audioBuffer.length + inputData.length)
      newBuffer.set(audioBuffer)
      newBuffer.set(inputData, audioBuffer.length)
      audioBuffer = newBuffer

      const now = Date.now()
      // Process every 3 seconds for better recognition
      if (now - lastProcessingTime >= 3000 && audioBuffer.length > 0) {
        if (hasSound(audioBuffer)) {
          isProcessing = true
          sendAudioForTranslation(audioBuffer).finally(() => {
            isProcessing = false
            audioBuffer = new Float32Array()
            lastProcessingTime = now
          })
        } else {
          // Clear buffer if no sound detected
          audioBuffer = new Float32Array()
          lastProcessingTime = now
        }
      }
    }

    sourceNodeRef.current.connect(processorNodeRef.current)
    processorNodeRef.current.connect(audioContextRef.current.destination)
  }

  // Audio processing setup for remote stream
  const setupRemoteAudioProcessing = async () => {
    try {
      if (!currentLanguage) return

      const remoteAudioTrack = remoteStream.getAudioTracks()[0]
      if (!remoteAudioTrack) {
        console.error('No remote audio track found')
        return
      }

      remoteSourceNodeRef.current =
        audioContextRef.current.createMediaStreamSource(
          new MediaStream([remoteAudioTrack])
        )
      setupRemoteScriptProcessor()
    } catch (error) {
      console.error('Remote audio processing setup failed:', error)
    }
  }

  // Script processor for remote audio
  const setupRemoteScriptProcessor = () => {
    remoteAudioProcessorRef.current =
      audioContextRef.current.createScriptProcessor(8192, 1, 1)
    let remoteAudioBuffer = new Float32Array()
    let lastRemoteProcessingTime = Date.now()

    remoteAudioProcessorRef.current.onaudioprocess = e => {
      // Don't process if already processing or socket not connected
      if (isRemoteAudioProcessing || !socket?.connected) return

      const inputData = e.inputBuffer.getChannelData(0)
      const newBuffer = new Float32Array(
        remoteAudioBuffer.length + inputData.length
      )
      newBuffer.set(remoteAudioBuffer)
      newBuffer.set(inputData, remoteAudioBuffer.length)
      remoteAudioBuffer = newBuffer

      const now = Date.now()
      // Process every 3 seconds for better recognition
      if (
        now - lastRemoteProcessingTime >= 3000 &&
        remoteAudioBuffer.length > 0
      ) {
        // Check for actual speech with a reasonable threshold
        if (hasSound(remoteAudioBuffer, 0.005)) {

          setIsRemoteAudioProcessing(true)
          sendRemoteAudioForTranslation(remoteAudioBuffer).finally(() => {
            setIsRemoteAudioProcessing(false)
            remoteAudioBuffer = new Float32Array()
            lastRemoteProcessingTime = now
          })
        } else {
          // Clear buffer if no sound detected
          remoteAudioBuffer = new Float32Array()
          lastRemoteProcessingTime = now
        }
      }
    }

    remoteSourceNodeRef.current.connect(remoteAudioProcessorRef.current)
    remoteAudioProcessorRef.current.connect(audioContextRef.current.destination)
  }

  // Send local audio for translation
  const sendAudioForTranslation = async audioData => {
    try {
      // Check socket connection before proceeding
      if (!socket?.connected) {
        console.warn('Socket not connected, cannot send audio for translation')
        return
      }

      const targetUser = getTargetUser()
      // Use fallback values if target user info is missing
      const targetLanguage = targetUser?.preferredLanguage || 'en'
      const targetUserId = targetUser?.id || 'unknown'

      console.log('Sending local audio for translation:', {
        sourceLanguage: currentLanguage,
        targetLanguage,
        userId: targetUserId
      })

      // Convert to PCM and create WAV buffer
      const pcmData = convertToInt16(audioData)
      const wavBuffer = createWavBuffer(pcmData)
      const base64Audio = await convertToBase64(wavBuffer)

      // Include requestId for tracking
      const requestId = `local-${Date.now()}`

      socket.emit('translateAudio', {
        audio: base64Audio,
        sourceLanguage: currentLanguage,
        targetLanguage,
        userId: targetUserId,
        sampleRate: 16000,
        encoding: 'WAV',
        requestId
      })
    } catch (error) {
      console.error('Error sending audio for translation:', error)
    }
  }

  // Send remote audio for translation
  const sendRemoteAudioForTranslation = async audioData => {
    try {
      // Check socket connection before proceeding
      if (!socket?.connected) {
        console.warn(
          'Socket not connected, cannot send remote audio for translation'
        )
        return
      }

      const targetUser = getTargetUser()
      // Use fallback values if target user info is missing
      const sourceLanguage = targetUser?.preferredLanguage || 'en'
      const targetUserId = targetUser?.id || 'unknown'

      console.log('Sending remote audio for translation:', {
        sourceLanguage,
        targetLanguage: currentLanguage,
        userId: targetUserId
      })

      // Convert to PCM and create WAV buffer
      const pcmData = convertToInt16(audioData)
      const wavBuffer = createWavBuffer(pcmData)
      const base64Audio = await convertToBase64(wavBuffer)

      // Include requestId for tracking
      const requestId = `remote-${Date.now()}`

      socket.emit('translateRemoteAudio', {
        audio: base64Audio,
        sourceLanguage,
        targetLanguage: currentLanguage,
        userId: targetUserId,
        sampleRate: 16000,
        encoding: 'WAV',
        requestId
      })
    } catch (error) {
      console.error('Error sending remote audio for translation:', error)
    }
  }

  // Cleanup functions
  const cleanupAudioProcessing = () => {
    if (processorNodeRef.current) {
      processorNodeRef.current.disconnect()
      processorNodeRef.current = null
    }
    if (sourceNodeRef.current) {
      sourceNodeRef.current.disconnect()
      sourceNodeRef.current = null
    }
  }

  const cleanupRemoteAudioProcessing = () => {
    if (remoteAudioProcessorRef.current) {
      remoteAudioProcessorRef.current.disconnect()
      remoteAudioProcessorRef.current = null
    }
    if (remoteSourceNodeRef.current) {
      remoteSourceNodeRef.current.disconnect()
      remoteSourceNodeRef.current = null
    }
  }

  // Set up audio translation event listeners
  useEffect(() => {
    if (!socket) return

    // TTS queue processor (processes one utterance at a time)
    const processTTSQueue = async () => {
      if (isSpeakingRef.current || ttsQueueRef.current.length === 0) return

      const nextItem = ttsQueueRef.current.shift()
      isSpeakingRef.current = true

      const synth = window.speechSynthesis
      
      // Wait for voices to load if they haven't already
      let voices = synth.getVoices()
      if (voices.length === 0) {
        await new Promise(resolve => {
          const checkVoices = () => {
            voices = synth.getVoices()
            if (voices.length > 0) {
              resolve()
            } else {
              setTimeout(checkVoices, 100)
            }
          }
          checkVoices()
        })
      }
      
      const utterance = new SpeechSynthesisUtterance(nextItem.text)
      utterance.lang = nextItem.lang
      utterance.rate = 0.9
      utterance.pitch = 1.0
      utterance.volume = 1.0

      // Better voice selection with fallbacks
      const langCode = nextItem.lang.split('-')[0]
      let preferredVoice = null
      
      // Try to find the best voice in order of preference
      preferredVoice = voices.find(voice => voice.lang === nextItem.lang) || // Exact match
                      voices.find(voice => voice.lang.startsWith(langCode)) || // Language match
                      voices.find(voice => voice.default) || // Default voice
                      voices[0] // Fallback to first available

      if (preferredVoice) {
        utterance.voice = preferredVoice
      }

      utterance.onstart = () => {
        // Set a timeout to prevent TTS from hanging
        const timeoutId = setTimeout(() => {
          if (isSpeakingRef.current && currentUtteranceRef.current === utterance) {
            console.warn('TTS timeout, forcing completion')
            synth.cancel()
            isSpeakingRef.current = false
            currentUtteranceRef.current = null
            setTimeout(processTTSQueue, 100)
          }
        }, 15000) // 15 second timeout
        
        utterance.timeoutId = timeoutId
      }

      utterance.onend = () => {
        // Clear timeout
        if (utterance.timeoutId) {
          clearTimeout(utterance.timeoutId)
        }
        
        isSpeakingRef.current = false
        currentUtteranceRef.current = null
        setTimeout(processTTSQueue, 100)
      }

      utterance.onerror = error => {
        console.error('TTS error:', error.error || error)
        
        // Clear timeout
        if (utterance.timeoutId) {
          clearTimeout(utterance.timeoutId)
        }
        
        isSpeakingRef.current = false
        currentUtteranceRef.current = null
        
        // Enhanced error recovery
        if (error.error === 'synthesis-failed' || error.error === 'synthesis-unavailable' || error.error === 'interrupted') {
          // Clear all speech synthesis state
          try {
            synth.cancel()
            synth.resume()
          } catch (e) {
            console.warn('Error clearing synth state:', e)
          }
          
          // Re-add the failed item to the front of the queue for retry
          if (nextItem && nextItem.text) {
            ttsQueueRef.current.unshift({
              ...nextItem,
              retryCount: (nextItem.retryCount || 0) + 1
            })
            
            // Only retry up to 3 times
            if ((nextItem.retryCount || 0) < 3) {
              setTimeout(() => {
                processTTSQueue()
              }, 1000)
            } else {
              console.warn('TTS max retries reached')
              setTimeout(processTTSQueue, 100)
            }
          }
        } else {
          setTimeout(processTTSQueue, 100)
        }
      }

      // Enhanced synthesis initialization
      try {
        // Clear any existing utterances first
        synth.cancel()
        
        // Ensure synth is in a good state
        if (synth.paused) {
          synth.resume()
        }
        
        currentUtteranceRef.current = utterance
        
        // Add a delay and ensure synth is ready before speaking
        setTimeout(() => {
          try {
            // Final check and clear before speaking
            if (synth.speaking || synth.pending) {
              synth.cancel()
            }
            
            // Wait a moment for cancel to complete
            setTimeout(() => {
              synth.speak(utterance)
            }, 100)
            
          } catch (speakError) {
            console.error('TTS speak error:', speakError)
            isSpeakingRef.current = false
            currentUtteranceRef.current = null
            setTimeout(processTTSQueue, 100)
          }
        }, 200)
        
      } catch (initError) {
        console.error('[TTS] Error initializing speech synthesis:', initError)
        isSpeakingRef.current = false
        currentUtteranceRef.current = null
        setTimeout(processTTSQueue, 100)
      }
    }

    // ===== OPTIMIZATION #3: TEXT-ONLY MODE with Client-Side TTS =====
    // Handle translated text and do TTS locally (90% less network data)
    const handleTranslatedText = async data => {
      if (!data) return

      const { text, sourceLanguage, targetLanguage, requestId, mode } = data

      // Prevent duplicate processing using persistent ref
      if (requestId && processedRequestsRef.current.has(requestId)) {
        console.log(`⏭️ [TEXT-ONLY] Skipping duplicate request ${requestId}`)
        return
      }
      if (requestId) {
        processedRequestsRef.current.add(requestId)

        // Clean up old requests (keep only last 100)
        if (processedRequestsRef.current.size > 100) {
          const requestsArray = Array.from(processedRequestsRef.current)
          processedRequestsRef.current.clear()
          requestsArray
            .slice(-50)
            .forEach(id => processedRequestsRef.current.add(id))
        }
      }

      console.log(`🎯 [TEXT-ONLY] Received translated text (mode: ${mode})`, {
        hasText: !!text,
        originalLength: text?.original?.length || 0,
        translatedLength: text?.translated?.length || 0,
        targetLanguage,
        requestId
      })

      // Update UI with transcription/translation text
      if (text) {
        setTranscribedText(text.original || '')
        setTranslatedText(text.translated || '')
      }

      // Add to TTS queue
      if (text?.translated && targetLanguage) {
        try {
          // Enhanced language mapping for better voice support
          const languageMap = {
            en: 'en-US',
            es: 'es-ES',
            hi: 'hi-IN',
            fr: 'fr-FR',
            de: 'de-DE',
            zh: 'zh-CN',
            ja: 'ja-JP',
            ar: 'ar-SA',
            pt: 'pt-PT',
            ru: 'ru-RU',
            it: 'it-IT',
            nl: 'nl-NL',
            sv: 'sv-SE',
            no: 'nb-NO',
            da: 'da-DK',
            fi: 'fi-FI',
            pl: 'pl-PL',
            tr: 'tr-TR',
            ko: 'ko-KR'
          }

          const lang = languageMap[targetLanguage] || `${targetLanguage}-${targetLanguage.toUpperCase()}`

          // Validate text before adding to queue
          const cleanText = text.translated.trim()
          if (cleanText && cleanText.length > 0) {
            ttsQueueRef.current.push({
              text: cleanText,
              lang: lang,
              requestId: requestId,
              timestamp: Date.now()
            })

            // Start processing with a small delay to ensure browser is ready
            setTimeout(() => {
              if (!isSpeakingRef.current) {
                processTTSQueue()
              }
            }, 200)
          } else {
            console.warn('TTS: Empty text, skipping')
          }
        } catch (error) {
          console.error('TTS failed:', error)
        }
      }
    }

    // Listen for text-only translations (new optimized mode)
    socket.on('translatedText', handleTranslatedText)

    // LEGACY: Keep old audio-based handler for backwards compatibility
    // (can be removed once all clients are updated)
    const handleTranslatedAudio = async data => {
      if (!data) return

      const { text, audio, requestId } = data

      console.log(
        `⭐ RECEIVED translatedAudio event, direction: ${
          requestId?.startsWith('remote') ? 'remote->local' : 'local->remote'
        }`,
        {
          hasText: !!text,
          hasAudio: !!audio,
          audioLength: audio ? audio.length : 0,
          requestId
        }
      )

      // Update UI with transcription/translation text
      if (text) {
        setTranscribedText(text.original || '')
        setTranslatedText(text.translated || '')
      }

      // Queue the translated audio if available, passing requestId to prevent duplicates
      if (audio) {
        queueAudio(audio, requestId)
      } else {
        console.warn('Received translatedAudio event without audio data')
      }
    }

    // Choose a single event to listen to based on your backend implementation
    // Option 1: If you want to use a single event for all translations:
    socket.on('translatedAudio', handleTranslatedAudio)

    // OR Option 2: If you need separate events for local and remote
    // socket.on('localAudioTranslated', handleTranslatedAudio);
    // socket.on('remoteAudioTranslated', handleTranslatedAudio);
    // Don't enable both options at once - that was causing duplicates

    // Handle transcript updates
    socket.on('audioTranscript', ({ text, isLocal }) => {
      console.log(`Received transcript update, isLocal: ${isLocal}`, { text })
      if (isLocal) {
        setLocalTranscript(text)
      } else {
        setRemoteTranscript(text)
      }
    })

    // Handle participant info updates
    socket.on('callParticipantInfo', data => {
      if (data.participantInfo) {
        console.log('Received call participant info:', data.participantInfo)
        setCallParticipant(data.participantInfo)
      }
    })

    // Add listeners for debugging
    socket.on('error', error => {
      console.error('Socket error:', error)
    })

    return () => {
      // Cancel any ongoing speech synthesis and clear queue
      if (window.speechSynthesis) {
        if (isSpeakingRef.current || currentUtteranceRef.current) {
          window.speechSynthesis.cancel()
          console.log('[TTS] Cancelled ongoing speech on cleanup')
        }
        ttsQueueRef.current = []
        isSpeakingRef.current = false
        currentUtteranceRef.current = null
      }

      socket.off('translatedText', handleTranslatedText) // New text-only mode
      socket.off('translatedAudio', handleTranslatedAudio) // Legacy audio mode
      socket.off('audioTranscript')
      socket.off('callParticipantInfo')
      socket.off('error')
    }
  }, [socket])

  return {
    transcribedText,
    translatedText,
    localTranscript,
    remoteTranscript,
    callParticipant,
    setCallParticipant
  }
}

export default useAudioProcessing
