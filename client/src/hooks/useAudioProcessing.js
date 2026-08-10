import { useState, useEffect, useRef } from 'react'
import {
  createOptimizedAudioContext,
  hasSound,
  convertToInt16,
  createWavBuffer
} from '../utils/audioProcessing'
import { normalizeVoiceLanguageCode } from '../constants/supportedLanguages'
import AudioMixer from '../services/AudioMixer'

/**
 * Custom hook for audio processing in calls with optimized TTS queue
 */
const useAudioProcessing = (
  localStream,
  remoteStream,
  socket,
  selectedUser,
  currentLanguage,
  currentUser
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
  // AEC (full-duplex) nodes — only used when ENABLE_AEC is on.
  const aecNodeRef = useRef(null)
  const aecRefInputRef = useRef(null) // GainNode feeding the AEC "far" input
  // Generation token for the async capture setup. Bumped on every cleanup so
  // an in-flight setupAudioProcessing() that resolves AFTER a teardown can
  // detect it's stale and abort — otherwise (e.g. StrictMode mount/unmount/
  // mount, or a quick effect re-run) two worklets attach to the same mic and
  // every frame is sent to STT twice → doubled transcripts.
  const captureSetupTokenRef = useRef(0)

  // Audio playback queue system
  const audioQueueRef = useRef([])
  const isPlayingRef = useRef(false)

  // TTS deduplication and queue management (persistent across re-renders)
  const processedRequestsRef = useRef(new Set())
  const currentUtteranceRef = useRef(null)
  const ttsQueueRef = useRef([])
  const isSpeakingRef = useRef(false)
  const ttsProcessorRef = useRef(null)
  const preferredVoiceByLanguageRef = useRef(new Map())

  // Streaming STT state — when true, raw PCM frames go to streamAudio
  // event instead of the batch translateAudio path.
  const streamingActiveRef = useRef(false)
  const streamConfigRef = useRef(null)

  // Buffer partial transcript/translation chunks and flush after a short pause.
  const pendingRemoteTranscriptRef = useRef('')
  const pendingOriginalTextRef = useRef('')
  const pendingTranslatedTextRef = useRef('')
  const pendingTargetLanguageRef = useRef((currentLanguage || 'en').split('-')[0])
  // Mirror of `currentLanguage` for the socket handlers below. They live in an
  // effect keyed on [socket], so a directly-captured `currentLanguage` is
  // frozen at whatever it was when the socket last changed — changing language
  // mid-call then picked TTS voices for the OLD language.
  const currentLanguageRef = useRef(currentLanguage)
  useEffect(() => {
    currentLanguageRef.current = currentLanguage
  }, [currentLanguage])
  const transcriptFlushTimerRef = useRef(null)
  const translationFlushTimerRef = useRef(null)
  const pendingTranslationStartedAtRef = useRef(0)
  const lastSpokenTextRef = useRef({ text: '', time: 0 })
  const lastTranslatedSequenceRef = useRef(0)
  const lastTranscriptSequenceRef = useRef(0)

  // Last caption text actually displayed to the user (with timestamp).
  // Used to suppress duplicate captions when the streaming session restarts
  // mid-call (e.g., language change → server re-finalizes the same audio
  // buffer in the new session, producing identical audioTranscript events).
  const lastDisplayedRemoteTranscriptRef = useRef({ text: '', time: 0 })
  const REMOTE_TRANSCRIPT_DUPLICATE_WINDOW_MS = 5000

  // ---- Latency tuning (low-latency real-time mode) ----
  // Aggressively cut artificial waits so captions/audio appear near-instantly.
  const FLUSH_DELAY_MS = 250          // was 1200 — show captions almost immediately
  const TTS_DUPLICATE_WINDOW_MS = 3000
  // Keep the mic gated this long after Web Speech 'onend' so the spoken audio
  // tail doesn't leak back into STT as echo. Mirrors the AudioMixer path.
  const TTS_ECHO_HANGOVER_MS = 400
  const LOCAL_TARGET_CHUNK_MS = 700   // was 1300 — send chunks ~2x faster
  const REMOTE_TARGET_CHUNK_MS = 700  // was 1200
  const MIN_CHUNK_MS = 450            // was 850 — allow shorter chunks
  const SILENCE_FLUSH_MS = 320        // was 520 — flush on shorter pauses
  const ENABLE_REMOTE_AUDIO_TRANSLATION = false
  // Experimental full-duplex mode. When ON, an NLMS adaptive-filter
  // AudioWorklet (aec-processor.js) cancels the echo of translated TTS from
  // the mic, so we no longer mute the mic during playback. Requires routing
  // TTS through the capture AudioContext as the AEC reference (handled below).
  // DEFAULT OFF — it needs real two-device tuning (speaker↔mic delay) and an
  // unaligned filter can add distortion, so the proven half-duplex path stays
  // the default until validated on hardware. Flip via VITE_ENABLE_AEC=1.
  const ENABLE_AEC = import.meta.env?.VITE_ENABLE_AEC === '1'
  // Prefer server-side Google TTS over the browser's Web Speech API for spoken
  // translations. Web Speech (speechSynthesis) is unreliable in Chrome — it
  // silently drops utterances, stalls after a while, and races with cancel(),
  // which shows up as "captions appear but no audio plays". Google TTS is
  // deterministic and we cache it server-side, so reliability wins. Set
  // VITE_PREFER_SERVER_TTS=0 to go back to client Web Speech.
  const PREFER_SERVER_TTS = import.meta.env?.VITE_PREFER_SERVER_TTS !== '0'
  const MIN_CONTEXT_WORDS = 2         // was 5 — show partial sentences sooner
  const MIN_CONTEXT_CHARS = 10        // was 24
  const MAX_CONTEXT_WAIT_MS = 1500    // was 3200 — cap the wait for more context
  const MAX_TTS_QUEUE_LENGTH = 25
  const MAX_PROCESSED_IDS = 100

  // Streaming STT: enables Google Cloud Speech streamingRecognize on the
  // server. Drops perceived latency by ~1.5–2 s vs. the batch path because
  // results come in as you speak. Set to false to use legacy batch mode.
  const USE_STREAMING_STT = true

  const TTS_LOCALE_FALLBACKS = {
    en: ['en-IN', 'en-GB', 'en-US'],
    hi: ['hi-IN', 'en-IN'],
    ur: ['ur-PK', 'hi-IN', 'en-IN'],
    sd: ['ur-PK', 'hi-IN', 'ar-SA', 'en-IN'],
    ar: ['ar-SA', 'ar-EG', 'en-IN'],
    zh: ['zh-CN', 'zh-TW', 'en-IN'],
    es: ['es-ES', 'es-MX', 'en-IN'],
    fr: ['fr-FR', 'fr-CA', 'en-IN'],
    de: ['de-DE', 'en-IN'],
    it: ['it-IT', 'en-IN'],
    ja: ['ja-JP', 'en-IN'],
    ko: ['ko-KR', 'en-IN'],
    pt: ['pt-BR', 'pt-PT', 'en-IN'],
    ru: ['ru-RU', 'en-IN'],
    bn: ['bn-IN', 'hi-IN', 'en-IN'],
    pa: ['pa-IN', 'hi-IN', 'en-IN'],
    ta: ['ta-IN', 'en-IN'],
    te: ['te-IN', 'en-IN'],
    gu: ['gu-IN', 'en-IN'],
    mr: ['mr-IN', 'en-IN'],
    ml: ['ml-IN', 'en-IN'],
    kn: ['kn-IN', 'en-IN']
  }

  const getClientTTSInfo = (language = 'en') => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return {
        supportsClientTTS: false,
        supportsTargetLanguageTTS: false,
        supportedTTSLanguagePrefixes: []
      }
    }

    const synth = window.speechSynthesis
    const voices = synth.getVoices()
    const supportedTTSLanguagePrefixes = Array.from(
      new Set(
        voices
          .map(voice => String(voice.lang || '').toLowerCase().split('-')[0])
          .filter(Boolean)
      )
    )

    const targetBase = String(language || 'en').toLowerCase().split('-')[0]
    const localeCandidates = getTTSLocaleCandidates(targetBase)
    const supportsTargetLanguageTTS =
      pickBestVoice(voices, localeCandidates) !== null

    return {
      supportsClientTTS: true,
      supportsTargetLanguageTTS,
      supportedTTSLanguagePrefixes
    }
  }

  const getTTSLocaleCandidates = language => {
    const raw = (language || 'en').toLowerCase()
    const base = raw.split('-')[0]

    const configured = TTS_LOCALE_FALLBACKS[base] || []
    const generic = [`${base}-${base.toUpperCase()}`, base]
    const finalFallback = ['en-IN']

    return Array.from(new Set([...configured, ...generic, ...finalFallback]))
  }

  const normalizeTTSInput = text => {
    if (!text || typeof text !== 'string') return ''

    // Normalize spacing/punctuation to avoid spelling-like playback artifacts.
    let normalized = text.normalize('NFC').replace(/\s+/g, ' ').trim()
    normalized = normalized.replace(/\s+([,.;!?])/g, '$1')
    normalized = normalized.replace(/([,.;!?])(\S)/g, '$1 $2')

    // Collapse patterns like "b o n j o u r" into "bonjour" when produced by chunking.
    normalized = normalized.replace(
      /\b(?:[^\W\d_]\s+){3,}[^\W\d_]\b/giu,
      spacedWord => spacedWord.replace(/\s+/g, '')
    )

    return normalized
  }

  const pickBestVoice = (voices, localeCandidates = []) => {
    const normalizedCandidates = localeCandidates.map(code =>
      String(code || '').toLowerCase()
    )
    const langPrefixes = Array.from(
      new Set(normalizedCandidates.map(code => code.split('-')[0]))
    )

    const scored = voices
      .map(voice => {
        const voiceLang = String(voice.lang || '').toLowerCase()
        const voicePrefix = voiceLang.split('-')[0]
        const exactIndex = normalizedCandidates.indexOf(voiceLang)
        const prefixIndex = langPrefixes.indexOf(voicePrefix)

        const hasLanguageMatch = exactIndex >= 0 || prefixIndex >= 0
        if (!hasLanguageMatch) return null

        let score = 0
        if (exactIndex >= 0) score += 120 - exactIndex * 5
        if (prefixIndex >= 0) score += 80 - prefixIndex * 4

        const voiceName = String(voice.name || '').toLowerCase()
        if (/neural|natural|premium|enhanced/.test(voiceName)) score += 20
        if (!voice.localService) score += 8
        if (voice.default) score += 5

        return { voice, score }
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)

    return scored.length > 0 ? scored[0].voice : null
  }

  const joinChunk = (base, chunk) => {
    const cleanChunk = (chunk || '').trim()
    if (!cleanChunk) return base
    if (!base) return cleanChunk

    const normalizedBase = String(base).replace(/\s+/g, ' ').trim()
    const baseWords = normalizedBase.split(' ').filter(Boolean)
    const chunkWords = cleanChunk.split(' ').filter(Boolean)
    const maxOverlap = Math.min(6, baseWords.length, chunkWords.length)

    for (let overlap = maxOverlap; overlap >= 1; overlap--) {
      const baseTail = baseWords
        .slice(baseWords.length - overlap)
        .join(' ')
        .toLowerCase()
      const chunkHead = chunkWords.slice(0, overlap).join(' ').toLowerCase()
      if (baseTail === chunkHead) {
        return `${normalizedBase} ${chunkWords.slice(overlap).join(' ')}`
          .replace(/\s+/g, ' ')
          .trim()
      }
    }

    return `${normalizedBase} ${cleanChunk}`.replace(/\s+/g, ' ').trim()
  }

  const shouldFlushNow = text => /[.!?]\s*$/.test((text || '').trim())

  const extractSequenceNumber = requestId => {
    if (!requestId) return 0
    const matches = String(requestId).match(/(\d{8,})$/)
    return matches ? Number(matches[1]) : 0
  }

  const normalizeForCompare = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase()

  const isRecentDuplicateCaption = candidate => {
    const norm = normalizeForCompare(candidate)
    if (!norm) return false
    const { text: prev, time } = lastDisplayedRemoteTranscriptRef.current
    if (!prev) return false
    if (Date.now() - time > REMOTE_TRANSCRIPT_DUPLICATE_WINDOW_MS) return false
    const prevNorm = normalizeForCompare(prev)
    // Exact match, OR one is a prefix/suffix of the other (covers the case
    // where a restart re-emits the same finalized text with minor edits).
    return (
      prevNorm === norm ||
      prevNorm.startsWith(norm) ||
      norm.startsWith(prevNorm) ||
      prevNorm.endsWith(norm) ||
      norm.endsWith(prevNorm)
    )
  }

  const flushRemoteTranscript = () => {
    const nextText = pendingRemoteTranscriptRef.current.trim()
    if (!nextText) return
    pendingRemoteTranscriptRef.current = ''
    if (isRecentDuplicateCaption(nextText)) return
    lastDisplayedRemoteTranscriptRef.current = { text: nextText, time: Date.now() }
    setRemoteTranscript(nextText)
  }

  const scheduleTranscriptFlush = immediate => {
    if (transcriptFlushTimerRef.current) {
      clearTimeout(transcriptFlushTimerRef.current)
      transcriptFlushTimerRef.current = null
    }

    if (immediate) {
      flushRemoteTranscript()
      return
    }

    transcriptFlushTimerRef.current = setTimeout(() => {
      flushRemoteTranscript()
      transcriptFlushTimerRef.current = null
    }, FLUSH_DELAY_MS)
  }

  const flushTranslationChunk = (force = false) => {
    const originalText = pendingOriginalTextRef.current.trim()
    const translatedTextValue = pendingTranslatedTextRef.current.trim()

    if (!originalText && !translatedTextValue) return

    const hasSentenceBoundary =
      shouldFlushNow(originalText) || shouldFlushNow(translatedTextValue)
    const translatedWordCount = translatedTextValue
      .split(/\s+/)
      .filter(Boolean).length
    const bufferAge = pendingTranslationStartedAtRef.current
      ? Date.now() - pendingTranslationStartedAtRef.current
      : 0
    const strongBoundary =
      hasSentenceBoundary &&
      (translatedWordCount >= MIN_CONTEXT_WORDS ||
        translatedTextValue.length >= MIN_CONTEXT_CHARS)
    const shouldWaitForMoreContext =
      translatedTextValue.length > 0 &&
      (translatedTextValue.length < MIN_CONTEXT_CHARS ||
        translatedWordCount < MIN_CONTEXT_WORDS) &&
      !strongBoundary &&
      bufferAge < MAX_CONTEXT_WAIT_MS

    if (!force && shouldWaitForMoreContext) {
      scheduleTranslationFlush(false)
      return
    }

    setTranscribedText(originalText)
    setTranslatedText(translatedTextValue)

    if (translatedTextValue) {
      const targetLanguage = (
        pendingTargetLanguageRef.current ||
        currentLanguageRef.current ||
        'en'
      )
        .toLowerCase()
        .split('-')[0]
      const localeCandidates = getTTSLocaleCandidates(targetLanguage)
      const normalizedSpeechText = normalizeTTSInput(translatedTextValue)

      if (!normalizedSpeechText) {
        pendingOriginalTextRef.current = ''
        pendingTranslatedTextRef.current = ''
        pendingTranslationStartedAtRef.current = 0
        return
      }

      const speechKey = normalizedSpeechText.toLowerCase()
      const recentlySpoken =
        lastSpokenTextRef.current.text === speechKey &&
        Date.now() - lastSpokenTextRef.current.time < TTS_DUPLICATE_WINDOW_MS
      const alreadyQueued = ttsQueueRef.current.some(
        item => String(item.text || '').toLowerCase() === speechKey
      )

      if (recentlySpoken || alreadyQueued) {
        pendingOriginalTextRef.current = ''
        pendingTranslatedTextRef.current = ''
        pendingTranslationStartedAtRef.current = 0
        return
      }

      ttsQueueRef.current.push({
        text: normalizedSpeechText,
        lang: localeCandidates[0] || 'en-IN',
        localeCandidates,
        requestId: `chunk-${Date.now()}`,
        timestamp: Date.now()
      })

      // Bound queue: drop oldest pending items if a flood arrives so we don't
      // grow unbounded under sustained translation load.
      if (ttsQueueRef.current.length > MAX_TTS_QUEUE_LENGTH) {
        const overflow = ttsQueueRef.current.length - MAX_TTS_QUEUE_LENGTH
        ttsQueueRef.current.splice(0, overflow)
        console.warn(`[TTS] Queue capped, dropped ${overflow} stale item(s)`)
      }

      setTimeout(() => {
        if (!isSpeakingRef.current) {
          if (typeof ttsProcessorRef.current === 'function') {
            ttsProcessorRef.current()
          }
        }
      }, 120)
    }

    pendingOriginalTextRef.current = ''
    pendingTranslatedTextRef.current = ''
    pendingTranslationStartedAtRef.current = 0
  }

  const scheduleTranslationFlush = immediate => {
    if (translationFlushTimerRef.current) {
      clearTimeout(translationFlushTimerRef.current)
      translationFlushTimerRef.current = null
    }

    if (immediate) {
      flushTranslationChunk()
      return
    }

    translationFlushTimerRef.current = setTimeout(() => {
      flushTranslationChunk()
      translationFlushTimerRef.current = null
    }, FLUSH_DELAY_MS)
  }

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
      const ttsInfo = getClientTTSInfo(currentLanguage || 'en')
      socket.emit('audioSystemReady', {
        ready: true,
        supportsClientTTS: ttsInfo.supportsClientTTS,
        supportsTargetLanguageTTS: ttsInfo.supportsTargetLanguageTTS,
        supportedTTSLanguagePrefixes: ttsInfo.supportedTTSLanguagePrefixes
      })
    }

    const handleVoicesChanged = () => {
      if (!socket?.connected) return
      const ttsInfo = getClientTTSInfo(currentLanguage || 'en')
      socket.emit('audioSystemReady', {
        ready: true,
        supportsClientTTS: ttsInfo.supportsClientTTS,
        supportsTargetLanguageTTS: ttsInfo.supportsTargetLanguageTTS,
        supportedTTSLanguagePrefixes: ttsInfo.supportedTTSLanguagePrefixes
      })
    }

    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.addEventListener('voiceschanged', handleVoicesChanged)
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

      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.removeEventListener(
          'voiceschanged',
          handleVoicesChanged
        )
      }
    }
  }, [socket, currentLanguage])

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
        // Full-duplex: play through the capture context so the AEC worklet
        // gets this audio as its echo reference. Only when it can't handle it
        // do we fall through to the normal AudioMixer path.
        const handledByAEC =
          typeof nextAudio === 'string' && (await playThroughAECReference(nextAudio))
        if (!handledByAEC) {
          // Ensure audio context is active
          await audioMixerRef.current.ensureAudioContextActive()
          // Race playback against a timeout so a hung playback promise can never
          // leave isPlayingRef stuck true (which would gate the mic forever and
          // capture nothing). 20s comfortably exceeds any real translated clip.
          await Promise.race([
            audioMixerRef.current.playTranslatedAudio(nextAudio),
            new Promise((_, reject) =>
              setTimeout(() => reject(new Error('playback timeout')), 20000)
            )
          ])
        }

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

    // Limit the size of the set to prevent memory leaks (FIFO, O(1)).
    while (processedAudioIdsRef.current.size > MAX_PROCESSED_IDS) {
      const oldestId = processedAudioIdsRef.current.values().next().value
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

  // ===== STREAMING STT LIFECYCLE =====
  // Open a streamingRecognize session on the server once we know the target
  // user. Tear it down when the call ends or participant changes.
  //
  // CRITICAL: the dependency array uses *stable primitives* (ids, language
  // codes), not whole objects. The parent re-fetches the user list on a
  // timer, which produces a new `selectedUser` object reference on every
  // poll. If we depended on the object ref, the effect would tear down and
  // reopen the Google streaming session on every refetch — and since
  // Google STT needs continuous audio context, every utterance straddling
  // a restart would be silently lost.
  const targetForStream = callParticipant || selectedUser
  const streamTargetUserId = targetForStream?.id || null
  // Both ends of a call must be voice-capable languages. `preferredLanguage`
  // can be a text-only code (Bhojpuri, Assamese, …) picked for chat, and
  // Google has no TTS voice for those — synthesis retries then fails, adding
  // ~20s of dead air. normalizeVoiceLanguageCode falls back to 'en'.
  const streamTargetLanguage = normalizeVoiceLanguageCode(targetForStream?.preferredLanguage)
  const streamSpeakerLanguage = normalizeVoiceLanguageCode(currentLanguage)

  useEffect(() => {
    if (!USE_STREAMING_STT) return
    if (!socket?.connected) return
    if (!streamTargetUserId) return

    const receiverLanguage = (streamTargetLanguage || 'en').split('-')[0]
    const candidateLanguages = Array.from(
      new Set([streamSpeakerLanguage, receiverLanguage, 'en', 'hi'])
    ).slice(0, 4)

    const ttsInfo = getClientTTSInfo(streamTargetLanguage)

    // Speech-adaptation hints: bias STT toward the participants' names (the
    // proper nouns generic models mangle most). Splitting on whitespace lets
    // multi-word names also boost their individual parts.
    const nameSources = [
      currentUser?.name || currentUser?.username,
      targetForStream?.name,
      selectedUser?.name,
      callParticipant?.name
    ].filter(Boolean)
    const phraseHints = Array.from(
      new Set(
        nameSources.flatMap(n => [n, ...String(n).split(/\s+/)]).filter(p => p && p.length > 1)
      )
    )

    const config = {
      targetUserId: streamTargetUserId,
      sourceLanguage: 'auto',
      targetLanguage: streamTargetLanguage,
      candidateLanguages,
      phraseHints,
      // When PREFER_SERVER_TTS is on we tell the server we CANNOT do client
      // TTS, so it synthesises with Google TTS and sends us audio to play
      // (reliable) instead of expecting flaky Web Speech to speak the text.
      supportsClientTTS: PREFER_SERVER_TTS ? false : ttsInfo.supportsTargetLanguageTTS,
      allowServerTTSFallback: true
    }
    streamConfigRef.current = config

    console.log('[Streaming-STT] Opening session', config)
    // Mark active OPTIMISTICALLY so the frame handler starts emitting
    // streamAudio frames immediately. The server-side handler silently
    // discards audio that arrives before its session exists (which is
    // only a few ms in practice), so this is safe and eliminates the
    // race where frames fall through to the batch path during startup.
    streamingActiveRef.current = true
    socket.emit('streamStart', config)

    const onStarted = () => {
      console.log('[Streaming-STT] Session started')
      streamingActiveRef.current = true
    }
    const onInterim = ({ text }) => {
      // Sender's own real-time caption (their words as they speak)
      if (text) setLocalTranscript(text)
    }
    const onInterimTranslated = ({ translated }) => {
      // Sender sees how their words are being translated for the receiver
      if (translated) setTranslatedText(translated)
    }
    const onFinal = ({ text, translated }) => {
      if (text) {
        setLocalTranscript(text)
        setTranscribedText(text)
      }
      if (translated) setTranslatedText(translated)
    }
    // Receiver-side partial captions — REPLACE (not append) the displayed
    // text so mid-sentence updates don't pile up.
    const onPartialTranscript = ({ text }) => {
      if (!text) return
      // Suppress redundant partials when an identical (or near-identical)
      // final was just shown — happens when the streaming session restarts
      // and the new session re-finalizes the prior audio buffer.
      if (isRecentDuplicateCaption(text)) return
      lastDisplayedRemoteTranscriptRef.current = { text, time: Date.now() }
      setRemoteTranscript(text)
    }
    const onPartialTranslation = ({ text }) => {
      if (text) setTranslatedText(text)
    }
    const onStreamError = ({ message }) => {
      console.warn('[Streaming-STT] Stream error, falling back to batch:', message)
      streamingActiveRef.current = false
    }

    socket.on('streamStarted', onStarted)
    socket.on('streamInterim', onInterim)
    socket.on('streamInterimTranslated', onInterimTranslated)
    socket.on('streamFinal', onFinal)
    socket.on('partialTranscript', onPartialTranscript)
    socket.on('partialTranslation', onPartialTranslation)
    socket.on('streamError', onStreamError)

    return () => {
      streamingActiveRef.current = false
      try { socket.emit('streamEnd') } catch { /* ignore */ }
      socket.off('streamStarted', onStarted)
      socket.off('streamInterim', onInterim)
      socket.off('streamInterimTranslated', onInterimTranslated)
      socket.off('streamFinal', onFinal)
      socket.off('partialTranscript', onPartialTranscript)
      socket.off('partialTranslation', onPartialTranslation)
      socket.off('streamError', onStreamError)
      streamConfigRef.current = null
    }
    // Stable primitives only — see comment above. Adding `selectedUser` /
    // `callParticipant` objects here would resurrect the per-poll session
    // churn bug.
  }, [socket, streamTargetUserId, streamTargetLanguage, streamSpeakerLanguage])

  // Initialize audio processing for local and remote streams
  useEffect(() => {
    if (!localStream || !remoteStream || !socket?.connected) return

    setupAudioProcessing()

    const trySetupRemoteAudio = () => {
      if (!ENABLE_REMOTE_AUDIO_TRANSLATION) return
      const hasRemoteAudio = remoteStream.getAudioTracks().length > 0
      if (hasRemoteAudio) {
        setupRemoteAudioProcessing()
      }
    }

    // Try immediately and retry when tracks are added later.
    trySetupRemoteAudio()
    remoteStream.addEventListener('addtrack', trySetupRemoteAudio)

    return () => {
      remoteStream.removeEventListener('addtrack', trySetupRemoteAudio)
      cleanupAudioProcessing()
      cleanupRemoteAudioProcessing()
    }
    // NOTE: `callParticipant` is intentionally NOT a dependency. Neither
    // setup function reads it (the per-frame handler pulls streaming state
    // from refs, and *who* the stream targets is handled by the streaming
    // effect above via `targetForStream`). When the `callParticipantInfo`
    // socket event arrives mid-call it flips `callParticipant` null→object;
    // if that were a dep, this effect would tear down and rebuild the whole
    // audio graph, disconnecting the worklet that feeds STT frames and
    // causing the server streaming session to go idle and reopen.
  }, [
    localStream,
    remoteStream,
    socket,
    currentLanguage,
    ENABLE_REMOTE_AUDIO_TRANSLATION
  ])

  // ---- Per-frame audio handler (used by both AudioWorklet and ScriptProcessor) ----
  // Returns a function that processes a single Float32 frame. Closes over
  // per-stream state (buffer, silence tracking) so each setup call gets a
  // fresh handler.
  const makeFrameHandler = () => {
    let audioBuffer = new Float32Array()
    let lastProcessingTime = Date.now()
    let isProcessing = false
    let chunkHasSpeech = false
    let silenceStartTime = null

    return inputData => {
      // Skip if disconnected or a batch translate is already in flight
      if (!socket?.connected || isProcessing) return

      // ---- Streaming STT path ----
      // Send raw Int16 PCM frames immediately (no buffering, no WAV header)
      // so the server-side streamingRecognize sees audio in real time.
      //
      // When streaming is the chosen mode we NEVER fall through to the
      // batch path — even if `streamingActiveRef` is momentarily false
      // (e.g. between a cleanup and the next effect tick). Mixing the two
      // paths produced double-captured audio and racing translations.
      if (USE_STREAMING_STT) {
        if (!streamingActiveRef.current) return

        // Echo suppression: while we're playing translated audio (AudioMixer)
        // or speaking via Web Speech TTS, the mic invariably picks up the
        // speaker output. Sending those frames to STT produces garbled
        // doubled transcripts like "मेरा नाम यह है नाम यह उज्जवल उज्जवल" —
        // STT is hearing the user's speech AND the echo of the previous
        // utterance's translation. Browser AEC handles the WebRTC peer track
        // but NOT our separate WebAudio playback path.
        //
        // Suppressing during playback means users have to wait their turn
        // (no interrupting the translation), which is fine for translated
        // calls and dramatically improves transcript quality.
        //
        // EXCEPTION: in full-duplex (AEC) mode the worklet has already
        // subtracted the echo of the TTS reference from these frames, so we
        // keep streaming during playback. We still gate on Web Speech TTS
        // (isSpeakingRef) because that path has no AEC reference and can't be
        // cancelled — only the AudioMixer/AEC path is echo-safe here.
        if (ENABLE_AEC) {
          if (isSpeakingRef.current) return
        } else if (isPlayingRef.current || isSpeakingRef.current) {
          return
        }

        try {
          const pcm = convertToInt16(inputData)
          socket.emit('streamAudio', {
            audio: pcm.buffer.slice(
              pcm.byteOffset,
              pcm.byteOffset + pcm.byteLength
            )
          })
        } catch (err) {
          console.warn('streamAudio emit failed:', err?.message || err)
        }
        return
      }

      // ---- Batch path (legacy — only when USE_STREAMING_STT is false) ----
      const inputHasSpeech = hasSound(inputData, 0.004)
      const newBuffer = new Float32Array(audioBuffer.length + inputData.length)
      newBuffer.set(audioBuffer)
      newBuffer.set(inputData, audioBuffer.length)
      audioBuffer = newBuffer

      if (inputHasSpeech) {
        chunkHasSpeech = true
        silenceStartTime = null
      } else if (chunkHasSpeech && silenceStartTime === null) {
        silenceStartTime = Date.now()
      }

      const now = Date.now()
      const chunkAge = now - lastProcessingTime
      const shouldFlushOnChunk = chunkAge >= LOCAL_TARGET_CHUNK_MS
      const shouldFlushOnSilence =
        chunkHasSpeech &&
        silenceStartTime !== null &&
        now - silenceStartTime >= SILENCE_FLUSH_MS &&
        chunkAge >= MIN_CHUNK_MS

      if ((shouldFlushOnChunk || shouldFlushOnSilence) && audioBuffer.length > 0) {
        if (chunkHasSpeech && hasSound(audioBuffer, 0.0035)) {
          isProcessing = true
          sendAudioForTranslation(audioBuffer).finally(() => {
            isProcessing = false
            audioBuffer = new Float32Array()
            chunkHasSpeech = false
            silenceStartTime = null
            lastProcessingTime = Date.now()
          })
        } else {
          audioBuffer = new Float32Array()
          chunkHasSpeech = false
          silenceStartTime = null
          lastProcessingTime = now
        }
      }
    }
  }

  // Audio processing setup for local stream
  // Prefers AudioWorklet (off-main-thread, no glitching). Falls back to
  // ScriptProcessor on browsers that don't support it.
  //
  // Concurrency note: this function is async (awaits audioWorklet.addModule)
  // and the effect that calls it can re-fire before the first call finishes.
  // We use `sourceNodeRef.current` as a synchronous "claim" — it's assigned
  // BEFORE the await, so a second concurrent entry hits the guard below and
  // bails out. Without this guard two capture paths attach to the same mic
  // and every frame goes to STT twice → doubled transcripts.
  const setupAudioProcessing = async () => {
    try {
      // OR (not AND): bail if either ref is set. sourceNodeRef gets set
      // synchronously below, before the worklet await — that's what blocks
      // re-entry. cleanupAudioProcessing nulls both refs so a fresh setup
      // after a teardown still proceeds.
      if (processorNodeRef.current || sourceNodeRef.current) return

      // Claim this generation. If a teardown happens while we're awaiting the
      // worklet module, the token advances and we abort instead of attaching
      // a second (duplicate) capture path.
      const myToken = captureSetupTokenRef.current

      audioContextRef.current = createOptimizedAudioContext()
      const audioTrack = localStream.getAudioTracks()[0]
      if (!audioTrack) {
        console.error('No audio track found')
        return
      }

      sourceNodeRef.current = audioContextRef.current.createMediaStreamSource(
        new MediaStream([audioTrack])
      )

      const supportsWorklet =
        typeof window !== 'undefined' &&
        'AudioWorkletNode' in window &&
        audioContextRef.current.audioWorklet

      if (supportsWorklet) {
        try {
          await setupAudioWorklet(myToken)
          return
        } catch (err) {
          // A teardown while we awaited addModule CLOSES this generation's
          // AudioContext, which makes addModule reject — that is not a real
          // worklet failure. Falling back here attached a ScriptProcessor to
          // the NEXT generation's context, alongside its worklet: two capture
          // paths sent every frame twice and Google transcribed each word
          // twice ("repeating every word").
          if (myToken !== captureSetupTokenRef.current) return
          console.warn(
            '[Audio] AudioWorklet setup failed, falling back to ScriptProcessor:',
            err?.message || err
          )
        }
      }

      if (myToken !== captureSetupTokenRef.current) return
      setupScriptProcessor(myToken)
    } catch (error) {
      console.error('Audio processing setup failed:', error)
    }
  }

  // Modern: AudioWorklet capture (runs on the dedicated audio thread)
  // `token` is the capture generation claimed by the caller; if it advances
  // (a teardown happened) while we await addModule, we abort so we never
  // attach a duplicate worklet to the mic.
  const setupAudioWorklet = async token => {
    const ctx = audioContextRef.current
    const handleFrame = makeFrameHandler()
    const isStale = () => token !== captureSetupTokenRef.current

    if (ENABLE_AEC) {
      // ---- Full-duplex path: NLMS echo canceller ----
      await ctx.audioWorklet.addModule('/aec-processor.js')
      if (isStale()) return
      // A capture path already attached while we awaited (e.g. the
      // ScriptProcessor fallback of an earlier attempt) — never stack a
      // second one, that double-sends every frame.
      if (processorNodeRef.current) return
      const aecNode = new AudioWorkletNode(ctx, 'aec-processor', {
        numberOfInputs: 2, // [0]=near (mic), [1]=far (TTS reference)
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: { batchSize: 512, filterLength: 1024, mu: 0.3 }
      })

      // A silent reference bus: TTS playback (routed through this same context)
      // connects here so the worklet can subtract its echo. Kept at unity gain;
      // it is NOT connected to the speakers (playback handles its own output).
      const refInput = ctx.createGain()
      refInput.gain.value = 1.0
      refInput.connect(aecNode, 0, 1)

      sourceNodeRef.current.connect(aecNode, 0, 0) // mic → near
      aecNode.connect(ctx.destination)             // keep the graph pulling

      aecNode.port.onmessage = e => {
        if (e?.data instanceof Float32Array) handleFrame(e.data)
      }

      aecNodeRef.current = aecNode
      aecRefInputRef.current = refInput
      processorNodeRef.current = aecNode
      console.log('[Audio] Using AudioWorklet capture WITH AEC (full-duplex)')
      return
    }

    // ---- Default half-duplex path: plain PCM capture ----
    await ctx.audioWorklet.addModule('/pcm-capture-processor.js')
    if (isStale()) return
    // Same duplicate-path guard as the AEC branch above.
    if (processorNodeRef.current) return
    const workletNode = new AudioWorkletNode(ctx, 'pcm-capture-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      // 512 samples ≈ 32 ms at 16 kHz (was 1024 ≈ 64 ms). Smaller batches post
      // PCM to the main thread twice as often, giving snappier interim captions
      // at a negligible CPU cost.
      processorOptions: { batchSize: 512 }
    })

    workletNode.port.onmessage = e => {
      if (e?.data instanceof Float32Array) handleFrame(e.data)
    }

    sourceNodeRef.current.connect(workletNode)
    // Connect to destination so the graph runs (output is silent — node
    // outputs nothing because process() doesn't write to outputs).
    workletNode.connect(ctx.destination)
    processorNodeRef.current = workletNode
    console.log('[Audio] Using AudioWorklet capture')
  }

  // Play a translated-audio WAV through the CAPTURE AudioContext when AEC is
  // on, so the worklet receives it as the echo reference. Returns true if it
  // handled playback (caller should then NOT use AudioMixer). Falls back to
  // returning false when AEC is off or anything is missing.
  const playThroughAECReference = async base64Wav => {
    if (!ENABLE_AEC || !aecRefInputRef.current || !audioContextRef.current) return false
    try {
      const ctx = audioContextRef.current
      if (ctx.state === 'suspended') await ctx.resume()
      const binary = atob(base64Wav)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
      const audioBuffer = await ctx.decodeAudioData(bytes.buffer)
      const src = ctx.createBufferSource()
      src.buffer = audioBuffer
      // Fan out: speakers (audible) AND the AEC reference bus (silent tap).
      src.connect(ctx.destination)
      src.connect(aecRefInputRef.current)
      src.start(0)
      await new Promise(resolve => {
        let done = false
        const finish = () => { if (!done) { done = true; resolve() } }
        src.onended = finish
        setTimeout(finish, audioBuffer.duration * 1000 + 1500)
      })
      return true
    } catch (err) {
      console.warn('[AEC] Reference playback failed, falling back:', err?.message || err)
      return false
    }
  }

  // Legacy fallback: ScriptProcessorNode (deprecated but widely supported).
  // `token` is the capture generation of the caller — a stale generation, a
  // torn-down context, or an already-attached processor all mean "do not
  // attach": a second capture path double-sends every audio frame.
  const setupScriptProcessor = token => {
    if (token !== captureSetupTokenRef.current) return
    if (processorNodeRef.current) return
    if (!audioContextRef.current || !sourceNodeRef.current) return

    const spNode = audioContextRef.current.createScriptProcessor(8192, 1, 1)
    const handleFrame = makeFrameHandler()
    spNode.onaudioprocess = e => {
      const inputData = e.inputBuffer.getChannelData(0)
      handleFrame(inputData)
    }
    sourceNodeRef.current.connect(spNode)
    spNode.connect(audioContextRef.current.destination)
    processorNodeRef.current = spNode
    console.log('[Audio] Using ScriptProcessor capture (fallback)')
  }

  // Audio processing setup for remote stream
  const setupRemoteAudioProcessing = async () => {
    try {
      if (!currentLanguage) return
      if (remoteAudioProcessorRef.current && remoteSourceNodeRef.current) {
        return
      }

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
    let remoteChunkHasSpeech = false
    let remoteSilenceStartTime = null

    remoteAudioProcessorRef.current.onaudioprocess = e => {
      // Don't process if already processing or socket not connected
      if (isRemoteAudioProcessing || !socket?.connected) return

      const inputData = e.inputBuffer.getChannelData(0)
      const inputHasSpeech = hasSound(inputData, 0.005)
      const newBuffer = new Float32Array(
        remoteAudioBuffer.length + inputData.length
      )
      newBuffer.set(remoteAudioBuffer)
      newBuffer.set(inputData, remoteAudioBuffer.length)
      remoteAudioBuffer = newBuffer

      if (inputHasSpeech) {
        remoteChunkHasSpeech = true
        remoteSilenceStartTime = null
      } else if (remoteChunkHasSpeech && remoteSilenceStartTime === null) {
        remoteSilenceStartTime = Date.now()
      }

      const now = Date.now()
      const chunkAge = now - lastRemoteProcessingTime
      const shouldFlushOnChunk = chunkAge >= REMOTE_TARGET_CHUNK_MS
      const shouldFlushOnSilence =
        remoteChunkHasSpeech &&
        remoteSilenceStartTime !== null &&
        now - remoteSilenceStartTime >= SILENCE_FLUSH_MS &&
        chunkAge >= MIN_CHUNK_MS

      if ((shouldFlushOnChunk || shouldFlushOnSilence) && remoteAudioBuffer.length > 0) {
        // Check for actual speech with a reasonable threshold
        if (remoteChunkHasSpeech && hasSound(remoteAudioBuffer, 0.005)) {

          setIsRemoteAudioProcessing(true)
          sendRemoteAudioForTranslation(remoteAudioBuffer).finally(() => {
            setIsRemoteAudioProcessing(false)
            remoteAudioBuffer = new Float32Array()
            remoteChunkHasSpeech = false
            remoteSilenceStartTime = null
            lastRemoteProcessingTime = Date.now()
          })
        } else {
          // Clear buffer if no sound detected
          remoteAudioBuffer = new Float32Array()
          remoteChunkHasSpeech = false
          remoteSilenceStartTime = null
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
      const targetUserId = targetUser?.id
      const speakerLanguage = (currentLanguage || 'en').split('-')[0]
      const receiverLanguage = (targetLanguage || 'en').split('-')[0]
      const candidateLanguages = Array.from(
        new Set([speakerLanguage, receiverLanguage, 'en', 'hi'])
      ).slice(0, 4)

      if (!targetUserId) {
        console.warn('Missing target user id for translateAudio request')
        return
      }

      console.log('Sending local audio for translation:', {
        sourceLanguage: 'auto',
        sourceLanguageHint: speakerLanguage,
        targetLanguage,
        userId: targetUserId
      })

      // Convert to PCM and create binary WAV payload (avoid base64 overhead)
      const pcmData = convertToInt16(audioData)
      const wavBuffer = createWavBuffer(pcmData)
      const binaryAudio = wavBuffer.buffer.slice(
        wavBuffer.byteOffset,
        wavBuffer.byteOffset + wavBuffer.byteLength
      )

      // Include requestId for tracking
      const requestId = `local-${Date.now()}`

      const ttsInfo = getClientTTSInfo(targetLanguage)

      socket.emit('translateAudio', {
        audio: binaryAudio,
        sourceLanguage: 'auto',
        sourceLanguageHint: speakerLanguage,
        targetLanguage,
        candidateLanguages,
        userId: targetUserId,
        deliveryMode: 'text-only',
        supportsClientTTS: ttsInfo.supportsTargetLanguageTTS,
        allowServerTTSFallback: true,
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
    if (!ENABLE_REMOTE_AUDIO_TRANSLATION) return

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
      const peerLanguage = (targetUser?.preferredLanguage || 'en').split('-')[0]
      const receiverLanguage = (currentLanguage || 'en').split('-')[0]
      const candidateLanguages = Array.from(
        new Set([peerLanguage, receiverLanguage, 'en', 'hi'])
      ).slice(0, 4)
      const targetUserId = targetUser?.id

      if (!targetUserId) {
        console.warn('Missing target user id for translateRemoteAudio request')
        return
      }

      console.log('Sending remote audio for translation:', {
        sourceLanguage: 'auto',
        sourceLanguageHint: peerLanguage,
        targetLanguage: currentLanguage,
        userId: targetUserId
      })

      // Convert to PCM and create binary WAV payload (avoid base64 overhead)
      const pcmData = convertToInt16(audioData)
      const wavBuffer = createWavBuffer(pcmData)
      const binaryAudio = wavBuffer.buffer.slice(
        wavBuffer.byteOffset,
        wavBuffer.byteOffset + wavBuffer.byteLength
      )

      // Include requestId for tracking
      const requestId = `remote-${Date.now()}`

      const ttsInfo = getClientTTSInfo(currentLanguage)

      socket.emit('translateRemoteAudio', {
        audio: binaryAudio,
        sourceLanguage: 'auto',
        sourceLanguageHint: peerLanguage,
        targetLanguage: currentLanguage,
        candidateLanguages,
        userId: targetUserId,
        deliveryMode: 'text-only',
        supportsClientTTS: ttsInfo.supportsTargetLanguageTTS,
        allowServerTTSFallback: true,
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
    // Invalidate any in-flight setupAudioProcessing(): if its addModule await
    // resolves after this teardown, it will see the bumped token and abort
    // instead of attaching a second capture path.
    captureSetupTokenRef.current += 1
    if (processorNodeRef.current) {
      // AudioWorkletNode has a .port — send a graceful stop so the worklet
      // terminates itself. ScriptProcessorNode just disconnects.
      try {
        if (processorNodeRef.current.port) {
          processorNodeRef.current.port.postMessage({ type: 'stop' })
          processorNodeRef.current.port.onmessage = null
        } else if (processorNodeRef.current.onaudioprocess) {
          processorNodeRef.current.onaudioprocess = null
        }
      } catch { /* ignore */ }
      try { processorNodeRef.current.disconnect() } catch { /* ignore */ }
      processorNodeRef.current = null
    }
    if (sourceNodeRef.current) {
      try { sourceNodeRef.current.disconnect() } catch { /* ignore */ }
      sourceNodeRef.current = null
    }
    if (aecRefInputRef.current) {
      try { aecRefInputRef.current.disconnect() } catch { /* ignore */ }
      aecRefInputRef.current = null
    }
    // processorNodeRef already pointed at the AEC node (stopped/disconnected
    // above); just drop the extra reference.
    aecNodeRef.current = null

    // Close the AudioContext too. The audio-graph effect depends on
    // `currentLanguage`, and the header language picker is reachable during a
    // call, so every mid-call language change re-ran setup and created another
    // context. Chrome caps a page at ~6 concurrent AudioContexts — past that
    // mic capture silently stops and captions die with no error.
    if (audioContextRef.current) {
      const ctx = audioContextRef.current
      audioContextRef.current = null
      try {
        if (ctx.state !== 'closed') ctx.close().catch(() => {})
      } catch { /* ignore */ }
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
      
      const speechText = normalizeTTSInput(nextItem.text)
      if (!speechText) {
        isSpeakingRef.current = false
        setTimeout(processTTSQueue, 100)
        return
      }

      const utterance = new SpeechSynthesisUtterance(speechText)
      const localeCandidates =
        nextItem.localeCandidates && nextItem.localeCandidates.length > 0
          ? nextItem.localeCandidates
          : getTTSLocaleCandidates(nextItem.lang)
      const targetLanguageKey = String(localeCandidates[0] || nextItem.lang || 'en')
        .toLowerCase()
        .split('-')[0]

      utterance.lang = localeCandidates[0] || 'en-IN'
      utterance.rate = 0.95
      utterance.pitch = 1.0
      utterance.volume = 1.0

      // Prefer exact/same-language neural-quality voices to avoid robotic spelling.
      let preferredVoice = null
      const cachedVoiceName = preferredVoiceByLanguageRef.current.get(
        targetLanguageKey
      )

      if (cachedVoiceName) {
        preferredVoice = voices.find(voice => voice.name === cachedVoiceName) || null
      }

      if (!preferredVoice) {
        preferredVoice = pickBestVoice(voices, localeCandidates)
        if (preferredVoice?.name) {
          preferredVoiceByLanguageRef.current.set(
            targetLanguageKey,
            preferredVoice.name
          )
        }
      }

      if (!preferredVoice) {
        preferredVoice =
          voices.find(voice => voice.default) ||
          voices.find(voice => String(voice.lang || '').toLowerCase() === 'en-us') ||
          voices[0]
      }

      if (preferredVoice) {
        utterance.voice = preferredVoice
        utterance.lang = preferredVoice.lang
      }

      utterance.onstart = () => {
        lastSpokenTextRef.current = {
          text: speechText.toLowerCase(),
          time: Date.now()
        }
      }

      utterance.onend = () => {
        // Clear timeout
        if (utterance.timeoutId) {
          clearTimeout(utterance.timeoutId)
        }

        currentUtteranceRef.current = null
        // Echo hangover: `onend` fires when synthesis finishes, but the spoken
        // audio is still propagating out the speakers and into the mic for a
        // moment afterward. Clearing the echo-gate (isSpeakingRef) immediately
        // lets that tail leak into STT and get re-transcribed (e.g. "हिंदी,
        // हिंदी"). Keep the mic gated briefly — mirrors the 500ms hangover on
        // the AudioMixer (server-TTS) playback path.
        setTimeout(() => {
          isSpeakingRef.current = false
          processTTSQueue()
        }, TTS_ECHO_HANGOVER_MS)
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

        // Watchdog — arm BEFORE speak(), not in onstart. Web Speech routinely
        // drops utterances silently (no onstart, no onend) after a cancel(),
        // on long text, or in a background tab. If we only armed the timeout in
        // onstart, a dropped utterance would leave isSpeakingRef stuck true
        // forever — which gates the mic permanently and captures NOTHING. By
        // arming it here we guarantee the gate is always released. Duration
        // scales with text length (~13 chars/s spoken) with an 8s floor / 30s cap.
        const watchdogMs = Math.min(30000, Math.max(8000, speechText.length * 130))
        utterance.timeoutId = setTimeout(() => {
          if (isSpeakingRef.current && currentUtteranceRef.current === utterance) {
            console.warn('[TTS] Watchdog fired — utterance never completed; releasing mic gate')
            try { synth.cancel() } catch { /* ignore */ }
            isSpeakingRef.current = false
            currentUtteranceRef.current = null
            setTimeout(processTTSQueue, 100)
          }
        }, watchdogMs)

        // Ensure synth is idle before speaking. Poll briefly instead of stacking
        // fixed setTimeouts so we don't race a still-cancelling utterance.
        const speakWhenReady = (attempt = 0) => {
          try {
            if ((synth.speaking || synth.pending) && attempt < 10) {
              synth.cancel()
              setTimeout(() => speakWhenReady(attempt + 1), 50)
              return
            }
            synth.speak(utterance)
          } catch (speakError) {
            console.error('TTS speak error:', speakError)
            isSpeakingRef.current = false
            currentUtteranceRef.current = null
            setTimeout(processTTSQueue, 100)
          }
        }
        speakWhenReady()
        
      } catch (initError) {
        console.error('[TTS] Error initializing speech synthesis:', initError)
        isSpeakingRef.current = false
        currentUtteranceRef.current = null
        setTimeout(processTTSQueue, 100)
      }
    }

    // Expose queue processor outside this effect scope.
    ttsProcessorRef.current = processTTSQueue

    // ===== OPTIMIZATION #3: TEXT-ONLY MODE with Client-Side TTS =====
    // Handle translated text and do TTS locally (90% less network data)
    const handleTranslatedText = async data => {
      if (!data) return

      const { text, targetLanguage, requestId, mode } = data
      const sequence = extractSequenceNumber(requestId)

      if (sequence && sequence < lastTranslatedSequenceRef.current) {
        console.warn(
          `[TEXT-ONLY] Skipping out-of-order translation chunk ${requestId}`
        )
        return
      }
      if (sequence) {
        lastTranslatedSequenceRef.current = sequence
      }

      pendingTargetLanguageRef.current = String(
        targetLanguage || currentLanguageRef.current || 'en'
      )
        .toLowerCase()
        .split('-')[0]

      // Prevent duplicate processing using persistent ref
      if (requestId && processedRequestsRef.current.has(requestId)) {
        console.log(`⏭️ [TEXT-ONLY] Skipping duplicate request ${requestId}`)
        return
      }
      if (requestId) {
        processedRequestsRef.current.add(requestId)
        // FIFO eviction (O(1) per overflow item, vs. O(n) clear+rebuild).
        while (processedRequestsRef.current.size > MAX_PROCESSED_IDS) {
          const oldest = processedRequestsRef.current.values().next().value
          processedRequestsRef.current.delete(oldest)
        }
      }

      console.log(`🎯 [TEXT-ONLY] Received translated text (mode: ${mode})`, {
        hasText: !!text,
        originalLength: text?.original?.length || 0,
        translatedLength: text?.translated?.length || 0,
        targetLanguage,
        requestId
      })

      // Buffer chunks and flush on punctuation or short silence.
      if (text) {
        if (!pendingTranslationStartedAtRef.current) {
          pendingTranslationStartedAtRef.current = Date.now()
        }
        pendingOriginalTextRef.current = joinChunk(
          pendingOriginalTextRef.current,
          text.original || ''
        )
        pendingTranslatedTextRef.current = joinChunk(
          pendingTranslatedTextRef.current,
          text.translated || ''
        )

        const flushNow =
          shouldFlushNow(text.original) || shouldFlushNow(text.translated)
        scheduleTranslationFlush(flushNow)
      }
    }

    // Listen for text-only translations (new optimized mode)
    socket.on('translatedText', handleTranslatedText)

    // LEGACY: Keep old audio-based handler for backwards compatibility
    // (can be removed once all clients are updated)
    const handleTranslatedAudio = async data => {
      if (!data) return

      const { text, audio, requestId } = data

      if (requestId) {
        processedRequestsRef.current.add(requestId)
        while (processedRequestsRef.current.size > MAX_PROCESSED_IDS) {
          const oldest = processedRequestsRef.current.values().next().value
          processedRequestsRef.current.delete(oldest)
        }
      }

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

    // One event carries every translation; the server never emitted the
    // separate localAudioTranslated / remoteAudioTranslated pair.
    socket.on('translatedAudio', handleTranslatedAudio)

    // Handle transcript updates
    const handleAudioTranscript = ({ text, isLocal, requestId }) => {
      console.log(`Received transcript update, isLocal: ${isLocal}`, { text })
      if (!isLocal) {
        const sequence = extractSequenceNumber(requestId)
        if (sequence && sequence < lastTranscriptSequenceRef.current) {
          console.warn('[TEXT-ONLY] Skipping out-of-order transcript chunk')
          return
        }
        if (sequence) {
          lastTranscriptSequenceRef.current = sequence
        }

        pendingRemoteTranscriptRef.current = joinChunk(
          pendingRemoteTranscriptRef.current,
          text || ''
        )

        const flushNow = shouldFlushNow(text)
        scheduleTranscriptFlush(flushNow)
      }
    }
    socket.on('audioTranscript', handleAudioTranscript)

    // Handle participant info updates
    const handleCallParticipantInfo = data => {
      if (data.participantInfo) {
        console.log('Received call participant info:', data.participantInfo)
        setCallParticipant(data.participantInfo)
      }
    }
    socket.on('callParticipantInfo', handleCallParticipantInfo)

    // Add listeners for debugging
    const handleSocketError = error => {
      console.error('Socket error:', error)
    }
    socket.on('error', handleSocketError)

    return () => {
      if (transcriptFlushTimerRef.current) {
        clearTimeout(transcriptFlushTimerRef.current)
        transcriptFlushTimerRef.current = null
      }

      if (translationFlushTimerRef.current) {
        clearTimeout(translationFlushTimerRef.current)
        translationFlushTimerRef.current = null
      }

      // Flush the trailing caption BEFORE tearing down the TTS queue.
      // flushTranslationChunk pushes onto ttsQueueRef, so running it after the
      // queue was emptied left an orphaned item in a ref that outlives the
      // call — the next call would open by speaking the previous call's last
      // sentence.
      flushRemoteTranscript()
      flushTranslationChunk(true)

      // Cancel any ongoing speech synthesis and clear queue
      if (window.speechSynthesis) {
        if (isSpeakingRef.current || currentUtteranceRef.current) {
          window.speechSynthesis.cancel()
          console.log('[TTS] Cancelled ongoing speech on cleanup')
        }
        isSpeakingRef.current = false
        currentUtteranceRef.current = null
      }
      ttsQueueRef.current = []
      ttsProcessorRef.current = null

      socket.off('translatedText', handleTranslatedText) // New text-only mode
      socket.off('translatedAudio', handleTranslatedAudio) // Legacy audio mode
      // Named handlers: the bare socket.off('event') form removes EVERY
      // listener for that event, including other subscribers'.
      socket.off('audioTranscript', handleAudioTranscript)
      socket.off('callParticipantInfo', handleCallParticipantInfo)
      socket.off('error', handleSocketError)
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
