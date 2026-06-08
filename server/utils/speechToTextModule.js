const speech = require('@google-cloud/speech')

// ---------------------------------------------------------------------------
// Google Cloud Speech-to-Text client
// ---------------------------------------------------------------------------
// Two credential strategies are supported:
//  1. Set GOOGLE_APPLICATION_CREDENTIALS to an absolute path to a JSON key file
//  2. Set GOOGLE_CLOUD_CREDENTIALS_JSON to the raw JSON content of the key file
//     (useful on cloud hosts where writing files is inconvenient)
// ---------------------------------------------------------------------------
const buildClientOptions = () => {
  const jsonCreds = process.env.GOOGLE_CLOUD_CREDENTIALS_JSON
  if (jsonCreds) {
    try {
      return { credentials: JSON.parse(jsonCreds) }
    } catch (err) {
      console.error('[STT] Failed to parse GOOGLE_CLOUD_CREDENTIALS_JSON:', err.message)
    }
  }
  // Falls back to GOOGLE_APPLICATION_CREDENTIALS file path automatically
  return {}
}

let sttClient
try {
  sttClient = new speech.SpeechClient(buildClientOptions())
  console.log('[STT] Google Cloud Speech client initialized')
} catch (err) {
  console.error('[STT] Failed to initialize Google Cloud Speech client:', err.message)
  console.error('[STT] Set GOOGLE_APPLICATION_CREDENTIALS or GOOGLE_CLOUD_CREDENTIALS_JSON to enable speech recognition')
}

// ---------------------------------------------------------------------------
// Language code mapping  (short code → BCP-47 locale required by Google STT)
// ---------------------------------------------------------------------------
const languageCodeMap = {
  en: 'en-IN',
  hi: 'hi-IN',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  it: 'it-IT',
  ja: 'ja-JP',
  ko: 'ko-KR',
  pt: 'pt-BR',
  ru: 'ru-RU',
  zh: 'zh-CN',
  ar: 'ar-SA',
  pa: 'pa-IN',
  // Indian languages
  mr: 'mr-IN',
  bn: 'bn-IN',
  gu: 'gu-IN',
  kn: 'kn-IN',
  ml: 'ml-IN',
  or: 'or-IN',
  ta: 'ta-IN',
  te: 'te-IN',
  ur: 'ur-IN',
  // Additional European languages
  cs: 'cs-CZ',
  da: 'da-DK',
  nl: 'nl-NL',
  fi: 'fi-FI',
  el: 'el-GR',
  he: 'he-IL',
  hu: 'hu-HU',
  id: 'id-ID',
  ms: 'ms-MY',
  nb: 'nb-NO',
  pl: 'pl-PL',
  ro: 'ro-RO',
  sk: 'sk-SK',
  sv: 'sv-SE',
  th: 'th-TH',
  tr: 'tr-TR',
  uk: 'uk-UA',
  vi: 'vi-VN'
}

const AUTO_DETECT_LANGUAGES = Array.from(new Set(Object.values(languageCodeMap)))

/**
 * Converts a short language code or BCP-47 locale to the full BCP-47 locale
 * expected by Google Cloud Speech.
 */
const getLocaleCode = languageCode => {
  if (!languageCode) return 'en-IN'
  const lower = languageCode.toLowerCase()
  // Already a BCP-47 code (contains a hyphen: 'en-US', 'hi-IN', …)
  if (lower.includes('-')) {
    // Normalise to the mapped code if we know it, else keep as-is
    const prefix = lower.split('-')[0]
    return languageCodeMap[prefix] || lower
  }
  return languageCodeMap[lower] || 'en-IN'
}

// Exported for callers that need to validate/map a language code
const getValidLanguageCode = languageCode => getLocaleCode(languageCode)

// ---------------------------------------------------------------------------
// WAV helpers
// ---------------------------------------------------------------------------
const MIN_WAV_SIZE = 44 // Minimum bytes for a valid WAV file

/**
 * Extracts the raw PCM payload from a WAV buffer by locating the 'data' chunk.
 * Falls back to slicing at byte 44 (standard header size) if the chunk is not found.
 */
const extractPcmFromWav = wavBuffer => {
  if (!wavBuffer || wavBuffer.length < MIN_WAV_SIZE) return null

  // Walk through RIFF chunks starting after 'RIFF', file-size, and 'WAVE'
  let offset = 12
  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.slice(offset, offset + 4).toString('ascii')
    const chunkSize = wavBuffer.readUInt32LE(offset + 4)
    if (chunkId === 'data') {
      return wavBuffer.slice(offset + 8, offset + 8 + chunkSize)
    }
    offset += 8 + chunkSize
    // RIFF chunks are word-aligned
    if (chunkSize % 2 !== 0) offset++
    // Guard against malformed files
    if (offset > wavBuffer.length) break
  }

  // Fallback: assume a standard 44-byte header
  console.warn('[STT] Could not locate data chunk; falling back to 44-byte header skip')
  return wavBuffer.slice(44)
}

/**
 * Returns true if the buffer starts with the RIFF/WAVE magic bytes.
 */
const isValidWavFormat = buffer => {
  if (!buffer || buffer.length < MIN_WAV_SIZE) return false
  const riff = buffer.slice(0, 4).toString('ascii')
  const wave = buffer.slice(8, 12).toString('ascii')
  if (riff !== 'RIFF' || wave !== 'WAVE') return false

  const numChannels = buffer.readUInt16LE(22)
  const sampleRate = buffer.readUInt32LE(24)
  const bitsPerSample = buffer.readUInt16LE(34)
  console.log(`[STT] WAV – channels: ${numChannels}, rate: ${sampleRate} Hz, bits: ${bitsPerSample}`)

  if (sampleRate !== 16000) console.warn(`[STT] Sample rate ${sampleRate} Hz (expected 16000)`)
  if (bitsPerSample !== 16) console.warn(`[STT] Bit depth ${bitsPerSample} (expected 16)`)
  if (numChannels !== 1) console.warn(`[STT] ${numChannels} channels (mono expected)`)

  return true
}

// ---------------------------------------------------------------------------
// Core speechToText function
// ---------------------------------------------------------------------------
/**
 * Transcribes a WAV audio buffer using Google Cloud Speech-to-Text.
 *
 * @param {Buffer} audioData          - WAV buffer (16 kHz, 16-bit, mono PCM)
 * @param {string} sourceLanguage     - BCP-47 locale or short code ('en', 'hi-IN', 'auto')
 * @param {number} maxRetries         - Max attempts (default 2)
 * @param {string[]} candidateLanguages - Additional languages to consider for auto-detection
 * @returns {Promise<string>}         - Transcribed text (empty string = no speech)
 */
const speechToText = async (
  audioData,
  sourceLanguage,
  maxRetries = 2,
  candidateLanguages = []
) => {
  if (!audioData || audioData.length < MIN_WAV_SIZE) {
    throw new Error('Invalid audio data: too small')
  }

  if (!isValidWavFormat(audioData)) {
    throw new Error('Invalid WAV format')
  }

  if (!sttClient) {
    throw new Error(
      'Google Cloud Speech client not initialized. ' +
      'Set GOOGLE_APPLICATION_CREDENTIALS or GOOGLE_CLOUD_CREDENTIALS_JSON.'
    )
  }

  // ---------------------------------------------------------------------------
  // Determine primary language and optional alternative languages
  // ---------------------------------------------------------------------------
  const isAutoDetect =
    typeof sourceLanguage === 'string' &&
    sourceLanguage.toLowerCase() === 'auto'

  // Google requires a primary languageCode even when alternatives are set
  const primaryLanguage = isAutoDetect
    ? 'en-IN'
    : getLocaleCode(sourceLanguage)

  // Build up to 3 alternative language codes (Google Cloud Speech limit)
  const alternativeLanguageCodes = []
  if (candidateLanguages.length > 0) {
    for (const lang of candidateLanguages) {
      const code = getLocaleCode(lang)
      if (
        code !== primaryLanguage &&
        !alternativeLanguageCodes.includes(code)
      ) {
        alternativeLanguageCodes.push(code)
        if (alternativeLanguageCodes.length >= 3) break
      }
    }
  } else if (isAutoDetect) {
    // Sensible defaults for auto-detect when no candidates provided
    alternativeLanguageCodes.push('hi-IN', 'es-ES')
  }

  // ---------------------------------------------------------------------------
  // Extract raw PCM (Google STT expects LINEAR16, no WAV header)
  // ---------------------------------------------------------------------------
  const pcmData = extractPcmFromWav(audioData)
  if (!pcmData || pcmData.length < 100) {
    throw new Error('Could not extract PCM data from WAV buffer')
  }

  const audioContent = pcmData.toString('base64')

  // ---------------------------------------------------------------------------
  // Request loop with retries
  // ---------------------------------------------------------------------------
  let attempts = 0
  let lastError = null

  while (attempts < maxRetries) {
    try {
      console.log(
        `[STT] Google Speech attempt ${attempts + 1}/${maxRetries} – ` +
        `language: ${primaryLanguage}, pcm: ${pcmData.length} bytes` +
        (alternativeLanguageCodes.length
          ? `, alternatives: ${alternativeLanguageCodes.join(', ')}`
          : '')
      )

      const config = {
        encoding: 'LINEAR16',
        sampleRateHertz: 16000,
        audioChannelCount: 1,
        languageCode: primaryLanguage,
        enableAutomaticPunctuation: true,
        // 'latest_short' is optimised for clips shorter than ~1 minute
        model: 'latest_short'
      }

      if (alternativeLanguageCodes.length > 0) {
        config.alternativeLanguageCodes = alternativeLanguageCodes
      }

      const [response] = await sttClient.recognize({
        audio: { content: audioContent },
        config
      })

      if (!response.results || response.results.length === 0) {
        console.warn('[STT] No speech detected (empty results)')
        return ''
      }

      const transcripts = response.results
        .map(result => (result.alternatives?.[0]?.transcript ?? '').trim())
        .filter(Boolean)
        .join(' ')
        .trim()

      if (!transcripts) {
        console.warn('[STT] All result alternatives were empty')
        return ''
      }

      console.log(
        `[STT] Transcribed: "${transcripts.substring(0, 80)}${
          transcripts.length > 80 ? '…' : ''
        }" (${transcripts.length} chars)`
      )
      return transcripts
    } catch (error) {
      lastError = error
      attempts++
      console.error(
        `[STT] Attempt ${attempts}/${maxRetries} failed:`,
        error.message
      )

      if (attempts < maxRetries) {
        // Exponential back-off (100 ms, 200 ms, …)
        await new Promise(resolve => setTimeout(resolve, 100 * attempts))
      }
    }
  }

  throw lastError || new Error('Speech-to-text failed after all attempts')
}

module.exports = {
  speechToText,
  getValidLanguageCode,
  AUTO_DETECT_LANGUAGES
}
