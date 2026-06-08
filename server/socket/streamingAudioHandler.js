/**
 * Streaming audio handler — Google Cloud Speech streamingRecognize().
 *
 * Sockets open one streaming session per call. The client sends raw 16 kHz
 * mono Int16 PCM frames; the server forwards them to Google STT and pushes
 * interim + final transcripts back. Final transcripts are translated and
 * routed to the receiver as `audioTranscript` + `translatedText` events
 * (the existing events the client already listens to).
 *
 * Stream lifecycle events (client → server):
 *   streamStart  { targetUserId, sourceLanguage, targetLanguage, candidateLanguages, supportsClientTTS, allowServerTTSFallback }
 *   streamAudio  Buffer | ArrayBuffer  (raw Int16 LE PCM @ 16 kHz mono, no header)
 *   streamEnd
 *
 * Stream events (server → sender):
 *   streamInterim   { text, language }
 *   streamFinal     { text, translated, language, targetLanguage }
 *   streamError     { message }
 *
 * Cross-talk events (server → receiver, already used by the batch path):
 *   audioTranscript { text, isLocal:false, language }
 *   translatedText  { text: { original, translated }, … }
 *   translatedAudio { audio: base64, … }  (only when server TTS is needed)
 */

const { SpeechClient } = require('@google-cloud/speech')
const { translateText } = require('../utils/translator')
const { textToSpeech } = require('../utils/textToSpeechModule')

// ---------------------------------------------------------------------------
// Google Speech client (shared across all streams; the library handles
// concurrency internally).
// ---------------------------------------------------------------------------
const buildClientOptions = () => {
  const jsonCreds = process.env.GOOGLE_CLOUD_CREDENTIALS_JSON
  if (jsonCreds) {
    try {
      return { credentials: JSON.parse(jsonCreds) }
    } catch (_) { /* fall through */ }
  }
  return {}
}

let speechClient
try {
  speechClient = new SpeechClient(buildClientOptions())
  console.log('[Streaming-STT] Speech client initialized')
} catch (err) {
  console.error('[Streaming-STT] Failed to init Speech client:', err.message)
}

// ---------------------------------------------------------------------------
// Per-socket session state
//   socket.id -> {
//     stream, config, restartTimer, lastAudioAt, started,
//     pendingFinals: number  // how many final results are awaiting translation
//   }
// ---------------------------------------------------------------------------
const sessions = new Map()

// Google enforces a 305-second max stream duration. We pre-emptively restart
// at 240 s to keep the session "always alive" without interrupting speech.
const STREAM_RESTART_MS = 240 * 1000

// If no audio arrives for this long, we close the stream to free resources.
// (User may have muted or stopped talking.)
const IDLE_TIMEOUT_MS = 60 * 1000

// ---- Interim translation throttle ----
// To give the receiver mid-sentence captions, we translate interim results
// too — but throttled so we don't burn translation quota on every keystroke
// from Google STT. ~700 ms feels live without hammering.
const INTERIM_TRANSLATE_INTERVAL_MS = 700
const INTERIM_TRANSLATE_MIN_CHARS = 8

// Window within which an identical repeated final transcript is treated as
// echo / re-finalization and dropped rather than re-spoken.
const FINAL_DEDUP_WINDOW_MS = 6000

// ---------------------------------------------------------------------------
// Language helpers
// ---------------------------------------------------------------------------
const languageCodeMap = {
  en: 'en-IN', hi: 'hi-IN', es: 'es-ES', fr: 'fr-FR', de: 'de-DE',
  it: 'it-IT', ja: 'ja-JP', ko: 'ko-KR', pt: 'pt-BR', ru: 'ru-RU',
  zh: 'zh-CN', ar: 'ar-SA', pa: 'pa-IN', mr: 'mr-IN', bn: 'bn-IN',
  gu: 'gu-IN', kn: 'kn-IN', ml: 'ml-IN', or: 'or-IN', ta: 'ta-IN',
  te: 'te-IN', ur: 'ur-IN'
}

const toBCP47 = code => {
  if (!code) return 'en-IN'
  const lower = code.toLowerCase()
  if (lower.includes('-')) {
    const prefix = lower.split('-')[0]
    return languageCodeMap[prefix] || lower
  }
  return languageCodeMap[lower] || 'en-IN'
}

const toShort = code => (code || 'en').toLowerCase().split('-')[0]

// ---------------------------------------------------------------------------
// Find a receiver's socket
// ---------------------------------------------------------------------------
const findReceiverSocket = (io, users, userId) => {
  for (const socketId of Object.keys(users)) {
    if (users[socketId]?.userId === userId) {
      return io.sockets.sockets.get(socketId) || null
    }
  }
  return null
}

const emitToUserSockets = (io, users, userId, eventName, payload) => {
  let count = 0
  Object.keys(users).forEach(socketId => {
    if (users[socketId]?.userId === userId) {
      const s = io.sockets.sockets.get(socketId)
      if (s && s.connected) {
        s.emit(eventName, payload)
        count++
      }
    }
  })
  return count
}

// ---------------------------------------------------------------------------
// Build the streamingRecognize() config
// ---------------------------------------------------------------------------
// Languages for which Google supports the high-accuracy `latest_long` model
// with `useEnhanced`. Anything NOT in this set (e.g. gu-IN, mr-IN, bn-IN, and
// most Indian regional languages) only supports the `default` model — asking
// for `latest_long` there throws an INVALID_ARGUMENT config error that, if
// unhandled, crashes the process. Keep this conservative; the error-driven
// fallback in openStream() is the safety net for anything missing here.
const LATEST_LONG_SUPPORTED = new Set([
  'en-US', 'en-GB', 'en-IN', 'en-AU', 'en-CA',
  'hi-IN', 'es-ES', 'es-US', 'fr-FR', 'de-DE',
  'it-IT', 'ja-JP', 'ko-KR', 'pt-BR', 'ru-RU',
  'zh-CN', 'nl-NL', 'pl-PL', 'id-ID'
])

const buildRecognitionConfig = (sessionConfig, opts = {}) => {
  // When the client says 'auto', use the first candidate language as primary
  // — the client always puts the SPEAKER's language first in that list. The
  // old fallback to a hardcoded 'en-IN' caused a real bug: a Hindi speaker
  // got primary='en-IN' with alternatives=['hi-IN'], and STT force-fit Hindi
  // sounds into English phonetics ("मेरा नाम" → "Mera naam"), so translation
  // produced romanized gibberish instead of English. Only fall back to en-IN
  // when no candidates were sent.
  let primary
  if (sessionConfig.sourceLanguage && sessionConfig.sourceLanguage !== 'auto') {
    primary = toBCP47(sessionConfig.sourceLanguage)
  } else if (sessionConfig.candidateLanguages?.length > 0) {
    primary = toBCP47(sessionConfig.candidateLanguages[0])
  } else {
    primary = 'en-IN'
  }

  // We deliberately do NOT set alternativeLanguageCodes. In this app every
  // user declares the language they speak, and the client always puts that
  // language first in candidateLanguages — so `primary` is already the
  // speaker's true language. Offering alternatives (especially en-IN) let
  // Google mis-fit Hindi speech into the English-India model and return a
  // *romanized* transcript tagged as en-IN ("कैसे हो तुम" → "kaise ho tum").
  // Downstream, src(en) === tgt(en) made us skip translation, so the listener
  // heard untranslated romanized Hindi. Trusting the declared language is far
  // more reliable than auto-detect for a "pick your language" translator.
  // Trade-off: a Hindi-declared user who speaks an English sentence will be
  // transcribed phonetically — acceptable for this product.
  const config = {
    encoding: 'LINEAR16',
    sampleRateHertz: 16000,
    audioChannelCount: 1,
    languageCode: primary,
    enableAutomaticPunctuation: true
  }

  // 'latest_short' is for voice commands — it terminates the stream after a
  // brief silence and is unsuitable for a continuous phone-call style
  // conversation. 'latest_long' keeps the recognizer alive across long pauses
  // and gives much higher recognition rates on multi-sentence speech. But it
  // isn't available for every language, and `opts.forceDefaultModel` lets
  // openStream() retry with the universally-supported `default` model after a
  // model-unsupported error. When neither applies we just omit `model`, which
  // means Google uses `default`.
  if (!opts.forceDefaultModel && LATEST_LONG_SUPPORTED.has(primary)) {
    config.model = 'latest_long'
    config.useEnhanced = true
  }

  // Speech adaptation — bias the recognizer toward known proper nouns (the
  // participants' names) and a few common conversational phrases. This is the
  // single biggest lever for names/short utterances, which generic models
  // otherwise mangle. `boost` 15 is a moderate nudge (range ~0–20).
  const hints = Array.isArray(sessionConfig.phraseHints)
    ? sessionConfig.phraseHints.filter(p => typeof p === 'string' && p.trim()).slice(0, 50)
    : []
  if (hints.length > 0) {
    config.speechContexts = [{ phrases: Array.from(new Set(hints)), boost: 15 }]
  }

  return {
    config,
    interimResults: true,
    singleUtterance: false
  }
}

// ---------------------------------------------------------------------------
// Open a new streaming session for the socket
// ---------------------------------------------------------------------------
const openStream = (io, socket, users, sessionConfig, openOpts = {}) => {
  if (!speechClient) {
    socket.emit('streamError', { message: 'Speech client not configured on server' })
    return null
  }

  const forceDefaultModel = openOpts.forceDefaultModel === true
  const request = buildRecognitionConfig(sessionConfig, { forceDefaultModel })
  const recognizeStream = speechClient.streamingRecognize(request)

  const session = {
    stream: recognizeStream,
    config: sessionConfig,
    restartTimer: null,
    lastAudioAt: Date.now(),
    started: Date.now(),
    // Whether this session is already running on the fallback `default` model.
    usingDefaultModel: forceDefaultModel,
    // Interim translation throttle state
    lastInterimTranslateAt: 0,
    lastInterimTranscript: '',
    // Duplicate-final suppression. Echo (the listener's TTS recaptured by
    // their mic) and session re-finalization both produce the same final
    // transcript twice in quick succession. Track the last emitted final so
    // we can drop an identical repeat within a short window.
    lastFinalText: '',
    lastFinalAt: 0
  }

  // ---- Data handler: emits interim / final transcripts ----
  recognizeStream.on('data', async data => {
    const result = data.results?.[0]
    if (!result || !result.alternatives?.[0]) return

    const transcript = (result.alternatives[0].transcript || '').trim()
    if (!transcript) return

    const detectedLang = result.languageCode || sessionConfig.sourceLanguage || 'en'

    if (!result.isFinal) {
      // Interim — echo to sender for their own real-time caption.
      socket.emit('streamInterim', { text: transcript, language: detectedLang })

      // ALSO translate (throttled) and push mid-sentence captions to the
      // receiver so they don't have to wait for sentence end. Skipped when
      // src == tgt, or when the same text was just translated.
      const srcShort = toShort(detectedLang)
      const tgtShort = toShort(sessionConfig.targetLanguage)
      const now = Date.now()
      const shouldTranslateInterim =
        srcShort !== tgtShort &&
        transcript.length >= INTERIM_TRANSLATE_MIN_CHARS &&
        transcript !== session.lastInterimTranscript &&
        now - session.lastInterimTranslateAt >= INTERIM_TRANSLATE_INTERVAL_MS &&
        sessionConfig.targetUserId

      if (shouldTranslateInterim) {
        session.lastInterimTranslateAt = now
        session.lastInterimTranscript = transcript

        // Fire-and-forget — we don't want interim work to block subsequent
        // STT data events.
        translateText(transcript, srcShort, tgtShort)
          .then(translated => {
            // Bail if the session has rotated or closed since we started
            if (sessions.get(socket.id) !== session) return

            // Echo translated interim to sender
            socket.emit('streamInterimTranslated', {
              text: transcript,
              translated,
              language: detectedLang
            })

            // Push partial caption to receiver — separate events so the
            // client can REPLACE (not append) the in-progress text.
            emitToUserSockets(io, users, sessionConfig.targetUserId, 'partialTranscript', {
              text: transcript,
              language: srcShort
            })
            emitToUserSockets(io, users, sessionConfig.targetUserId, 'partialTranslation', {
              text: translated,
              sourceLanguage: srcShort,
              targetLanguage: tgtShort
            })
          })
          .catch(err => {
            // Don't spam logs — interim failures are common and harmless
            if (err?.message && !err.message.includes('429')) {
              console.warn('[Streaming-STT] Interim translate failed:', err.message)
            }
          })
      }
      return
    }

    // Reset interim tracking when a final lands
    session.lastInterimTranscript = ''
    session.lastInterimTranslateAt = 0

    // NOTE: we deliberately do NOT gate on STT confidence. Google returns low
    // confidence (0.3–0.6) for perfectly correct transcriptions in Indian
    // languages and accented English, so a confidence threshold drops far more
    // good speech than bad. The duplicate-final guard below + the client-side
    // capture fixes handle the actual garbage; confidence is too noisy to use.

    // Drop an identical final that arrives within the dedup window — almost
    // always echo (listener's TTS recaptured) or a session re-finalization,
    // not the speaker genuinely repeating themselves a second time.
    const normalizedFinal = transcript.toLowerCase().replace(/\s+/g, ' ').trim()
    const now = Date.now()
    if (
      normalizedFinal === session.lastFinalText &&
      now - session.lastFinalAt < FINAL_DEDUP_WINDOW_MS
    ) {
      console.log(`[Streaming-STT] Dropping duplicate final for ${socket.id}: "${transcript}"`)
      session.lastFinalAt = now
      return
    }
    session.lastFinalText = normalizedFinal
    session.lastFinalAt = now

    // Final transcript — translate and broadcast to receiver
    const srcShort = toShort(detectedLang)
    const tgtShort = toShort(sessionConfig.targetLanguage)

    let translated = transcript
    try {
      if (srcShort !== tgtShort) {
        translated = await translateText(transcript, srcShort, tgtShort)
      }
    } catch (err) {
      console.error('[Streaming-STT] Translation failed:', err.message)
    }

    // 1) Tell sender we have a final result (with its translation)
    socket.emit('streamFinal', {
      text: transcript,
      translated,
      language: detectedLang,
      targetLanguage: sessionConfig.targetLanguage
    })

    // 2) Push transcript caption to receiver
    if (sessionConfig.targetUserId) {
      emitToUserSockets(io, users, sessionConfig.targetUserId, 'audioTranscript', {
        text: transcript,
        isLocal: false,
        language: srcShort
      })

      // 3) Push translated text (client TTS handles the rest)
      const textPayload = {
        text: { original: transcript, translated },
        sourceLanguage: srcShort,
        targetLanguage: tgtShort,
        timestamp: Date.now(),
        mode: 'streaming'
      }

      // Optional server-side TTS fallback
      if (sessionConfig.allowServerTTSFallback && !sessionConfig.supportsClientTTS) {
        try {
          const audio = await textToSpeech(translated, tgtShort)
          emitToUserSockets(io, users, sessionConfig.targetUserId, 'translatedAudio', {
            ...textPayload,
            audio: audio.toString('base64')
          })
        } catch (err) {
          console.error('[Streaming-STT] Server TTS failed, sending text only:', err.message)
          emitToUserSockets(io, users, sessionConfig.targetUserId, 'translatedText', textPayload)
        }
      } else {
        emitToUserSockets(io, users, sessionConfig.targetUserId, 'translatedText', textPayload)
      }
    }
  })

  recognizeStream.on('error', err => {
    const message = err?.message || String(err)
    console.error(`[Streaming-STT] Stream error for ${socket.id}:`, message)

    // Only the active session may react to its own error.
    if (sessions.get(socket.id) !== session) return

    // A config error like "model is currently not supported for language" is
    // PERMANENT — retrying the same request loops forever (and the unhandled
    // error event crashes the process). If we haven't already, retry once on
    // the universally-supported `default` model. The INVALID_ARGUMENT gRPC
    // code is 3.
    const isModelUnsupported =
      /model.*not supported/i.test(message) ||
      (err?.code === 3 && /model/i.test(message))

    if (isModelUnsupported && !session.usingDefaultModel) {
      console.warn(
        `[Streaming-STT] Model unsupported for this language; retrying ${socket.id} on the default model`
      )
      cleanupSession(session)
      sessions.delete(socket.id)
      setTimeout(() => {
        if (!socket.connected) return
        const newSession = openStream(io, socket, users, sessionConfig, {
          forceDefaultModel: true
        })
        if (newSession) sessions.set(socket.id, newSession)
      }, 300)
      return
    }

    // Surface non-recoverable config errors to the sender instead of hot-looping.
    if (err?.code === 3) {
      console.error(`[Streaming-STT] Non-recoverable config error for ${socket.id}; not restarting`)
      socket.emit('streamError', { message })
      cleanupSession(session)
      sessions.delete(socket.id)
      return
    }

    // Otherwise assume a transient error (network blip, etc.) and restart
    // once with the same config.
    socket.emit('streamError', { message })
    cleanupSession(session)
    sessions.delete(socket.id)
    setTimeout(() => {
      if (!socket.connected) return
      const newSession = openStream(io, socket, users, sessionConfig, {
        forceDefaultModel: session.usingDefaultModel
      })
      if (newSession) sessions.set(socket.id, newSession)
    }, 500)
  })

  recognizeStream.on('end', () => {
    console.log(`[Streaming-STT] Stream ended for ${socket.id}`)
    // Google can close the stream on its own (e.g. after long silence, or
    // at the 305 s hard cap). If the session is still the active one and
    // the socket is still connected, transparently restart so the user
    // doesn't lose recognition for the rest of the call.
    if (sessions.get(socket.id) !== session) return
    if (!socket.connected) return
    // Stream already closed normally — skip cleanup (it would try to .end()
    // an already-ended stream). Just clear the restart timer.
    if (session.restartTimer) {
      clearTimeout(session.restartTimer)
      session.restartTimer = null
    }
    sessions.delete(socket.id)
    setTimeout(() => {
      if (!socket.connected) return
      console.log(`[Streaming-STT] Auto-restarting after natural end for ${socket.id}`)
      const newSession = openStream(io, socket, users, sessionConfig, {
        forceDefaultModel: session.usingDefaultModel
      })
      if (newSession) sessions.set(socket.id, newSession)
    }, 200)
  })

  // Pre-emptive restart before Google's 305s hard limit
  session.restartTimer = setTimeout(() => {
    console.log(`[Streaming-STT] Pre-emptive restart for ${socket.id}`)
    if (sessions.get(socket.id) !== session) return
    cleanupSession(session)
    const newSession = openStream(io, socket, users, sessionConfig, {
      forceDefaultModel: session.usingDefaultModel
    })
    if (newSession) sessions.set(socket.id, newSession)
  }, STREAM_RESTART_MS)

  console.log(`[Streaming-STT] Opened stream for ${socket.id}`, {
    language: request.config.languageCode,
    targetUserId: sessionConfig.targetUserId,
    targetLanguage: sessionConfig.targetLanguage
  })

  return session
}

const cleanupSession = session => {
  if (!session) return
  if (session.restartTimer) {
    clearTimeout(session.restartTimer)
    session.restartTimer = null
  }
  if (session.stream) {
    try {
      session.stream.removeAllListeners('data')
      session.stream.removeAllListeners('error')
      session.stream.removeAllListeners('end')
      // A stream can still emit a late 'error' while/after we end it (e.g. an
      // in-flight config rejection draining out). With no listener attached,
      // Node treats 'error' as fatal and crashes the whole process. Keep a
      // no-op listener so these late errors are swallowed harmlessly.
      session.stream.on('error', () => {})
      session.stream.end()
    } catch (err) {
      // ignore
    }
    session.stream = null
  }
}

const closeSession = socketId => {
  const session = sessions.get(socketId)
  if (!session) return
  cleanupSession(session)
  sessions.delete(socketId)
  console.log(`[Streaming-STT] Closed session for ${socketId}`)
}

// ---------------------------------------------------------------------------
// Normalize incoming audio data (Buffer / ArrayBuffer / typed array)
// ---------------------------------------------------------------------------
const toBuffer = audio => {
  if (!audio) return null
  if (Buffer.isBuffer(audio)) return audio
  if (audio instanceof ArrayBuffer) return Buffer.from(audio)
  if (ArrayBuffer.isView(audio)) return Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength)
  if (audio.type === 'Buffer' && Array.isArray(audio.data)) return Buffer.from(audio.data)
  return null
}

// ---------------------------------------------------------------------------
// Public handler
// ---------------------------------------------------------------------------
const handleStreamingAudio = (io, socket, users) => {
  socket.on('streamStart', sessionConfig => {
    try {
      closeSession(socket.id) // Close any prior session

      const cfg = {
        targetUserId: sessionConfig?.targetUserId || sessionConfig?.userId,
        sourceLanguage: sessionConfig?.sourceLanguage || 'auto',
        targetLanguage: sessionConfig?.targetLanguage || 'en',
        candidateLanguages: Array.isArray(sessionConfig?.candidateLanguages)
          ? sessionConfig.candidateLanguages
          : [],
        phraseHints: Array.isArray(sessionConfig?.phraseHints)
          ? sessionConfig.phraseHints
          : [],
        supportsClientTTS: sessionConfig?.supportsClientTTS !== false,
        allowServerTTSFallback: sessionConfig?.allowServerTTSFallback !== false
      }

      if (!cfg.targetUserId) {
        socket.emit('streamError', { message: 'Missing targetUserId' })
        return
      }

      const session = openStream(io, socket, users, cfg)
      if (session) {
        sessions.set(socket.id, session)
        socket.emit('streamStarted', { ok: true })
      }
    } catch (err) {
      console.error('[Streaming-STT] streamStart failed:', err)
      socket.emit('streamError', { message: err.message })
    }
  })

  socket.on('streamAudio', payload => {
    const session = sessions.get(socket.id)
    if (!session || !session.stream) return

    const audio = payload?.audio !== undefined ? payload.audio : payload
    const buf = toBuffer(audio)
    if (!buf || buf.length === 0) return

    session.lastAudioAt = Date.now()
    try {
      session.stream.write(buf)
    } catch (err) {
      console.error(`[Streaming-STT] write failed for ${socket.id}:`, err.message)
    }
  })

  socket.on('streamEnd', () => closeSession(socket.id))

  socket.on('disconnect', () => closeSession(socket.id))
}

// ---------------------------------------------------------------------------
// Idle cleanup — runs every 30 s, closes sessions with no audio recently
// ---------------------------------------------------------------------------
setInterval(() => {
  const now = Date.now()
  for (const [socketId, session] of sessions.entries()) {
    if (now - session.lastAudioAt > IDLE_TIMEOUT_MS) {
      console.log(`[Streaming-STT] Closing idle session ${socketId}`)
      closeSession(socketId)
    }
  }
}, 30 * 1000)

module.exports = handleStreamingAudio
