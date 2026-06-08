const textToSpeechLib = require('@google-cloud/text-to-speech')

// ---------------------------------------------------------------------------
// Google Cloud Text-to-Speech client
// ---------------------------------------------------------------------------
// Credential strategies (same as speechToTextModule):
//  1. GOOGLE_APPLICATION_CREDENTIALS  – path to a JSON service-account key file
//  2. GOOGLE_CLOUD_CREDENTIALS_JSON   – raw JSON content of the key file
// ---------------------------------------------------------------------------
const buildClientOptions = () => {
  const jsonCreds = process.env.GOOGLE_CLOUD_CREDENTIALS_JSON
  if (jsonCreds) {
    try {
      return { credentials: JSON.parse(jsonCreds) }
    } catch (err) {
      console.error('[TTS] Failed to parse GOOGLE_CLOUD_CREDENTIALS_JSON:', err.message)
    }
  }
  return {}
}

let ttsClient
try {
  ttsClient = new textToSpeechLib.TextToSpeechClient(buildClientOptions())
  console.log('[TTS] Google Cloud Text-to-Speech client initialized')
} catch (err) {
  console.error('[TTS] Failed to initialize Google Cloud TTS client:', err.message)
}

// ---------------------------------------------------------------------------
// Language code mapping  (short code → BCP-47 locale)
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
  ar: 'ar-XA', // Google TTS uses ar-XA for Arabic
  pa: 'pa-IN',
  // Indian languages
  mr: 'mr-IN',
  bn: 'bn-IN',
  gu: 'gu-IN',
  kn: 'kn-IN',
  ml: 'ml-IN',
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

const getLocaleCode = languageCode => {
  if (!languageCode) return 'en-IN'
  const lower = languageCode.toLowerCase()
  if (lower.includes('-')) {
    const prefix = lower.split('-')[0]
    return languageCodeMap[prefix] || lower
  }
  return languageCodeMap[lower] || 'en-IN'
}

// ---------------------------------------------------------------------------
// WAV header builder
// ---------------------------------------------------------------------------
// Google TTS with LINEAR16 encoding returns raw PCM (no header).
// We wrap it in a standard RIFF/WAVE container so the rest of the pipeline
// (speechTranslator.js → AudioMixer.decodeAudioData) gets a valid WAV file.
// ---------------------------------------------------------------------------
const WAV_SAMPLE_RATE = 16000
const WAV_CHANNELS = 1
const WAV_BITS_PER_SAMPLE = 16
const WAV_BYTE_RATE = (WAV_SAMPLE_RATE * WAV_CHANNELS * WAV_BITS_PER_SAMPLE) / 8
const WAV_BLOCK_ALIGN = (WAV_CHANNELS * WAV_BITS_PER_SAMPLE) / 8

// ---------------------------------------------------------------------------
// Synthesised-audio cache. Conversations repeat phrases constantly ("hello",
// "how are you", names). Caching the WAV by (locale, text) skips a Google TTS
// round-trip — cutting both latency and cost for repeats. Buffers are small
// (tens of KB) so a few hundred entries is cheap.
// ---------------------------------------------------------------------------
const ttsCache = new Map()
const TTS_CACHE_MAX = 300

const ttsCacheKey = (localeCode, text) => `${localeCode}:${text}`

const ttsCacheGet = key => {
  const hit = ttsCache.get(key)
  if (!hit) return null
  // Refresh LRU order
  ttsCache.delete(key)
  ttsCache.set(key, hit)
  return hit
}

const ttsCacheSet = (key, buffer) => {
  ttsCache.set(key, buffer)
  if (ttsCache.size > TTS_CACHE_MAX) {
    // Evict oldest (first inserted)
    ttsCache.delete(ttsCache.keys().next().value)
  }
}

const buildWavBuffer = pcmBuffer => {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + pcmBuffer.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)            // fmt chunk size
  header.writeUInt16LE(1, 20)             // PCM format
  header.writeUInt16LE(WAV_CHANNELS, 22)
  header.writeUInt32LE(WAV_SAMPLE_RATE, 24)
  header.writeUInt32LE(WAV_BYTE_RATE, 28)
  header.writeUInt16LE(WAV_BLOCK_ALIGN, 32)
  header.writeUInt16LE(WAV_BITS_PER_SAMPLE, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcmBuffer.length, 40)
  return Buffer.concat([header, pcmBuffer])
}

// ---------------------------------------------------------------------------
// Connection / smoke test
// ---------------------------------------------------------------------------
/**
 * Verifies that the Google Cloud TTS credentials are working by synthesising
 * a very short test phrase.  Returns true on success, false on failure.
 */
const testSpeechConnection = async () => {
  if (!ttsClient) return false
  try {
    const [response] = await ttsClient.synthesizeSpeech({
      input: { text: 'test' },
      voice: { languageCode: 'en-IN', ssmlGender: 'FEMALE' },
      audioConfig: {
        audioEncoding: 'LINEAR16',
        sampleRateHertz: WAV_SAMPLE_RATE
      }
    })
    return !!(response && response.audioContent && response.audioContent.length > 0)
  } catch (error) {
    console.error('[TTS] Connection test failed:', error.message)
    return false
  }
}

// Alias kept for backward compatibility (previously testAzureSpeechConnection)
const testAzureSpeechConnection = testSpeechConnection

// ---------------------------------------------------------------------------
// Core textToSpeech function
// ---------------------------------------------------------------------------
/**
 * Converts text to speech using Google Cloud Text-to-Speech.
 *
 * Returns a WAV buffer (RIFF/WAVE, 16 kHz, 16-bit, mono PCM) identical in
 * format to what the old Azure TTS module was producing, so no changes are
 * needed in speechTranslator.js or the client.
 *
 * @param {string} text            - Text to synthesise
 * @param {string} targetLanguage  - Target language code ('en', 'hi-IN', …)
 * @param {number} maxRetries      - Max attempts (default 3)
 * @returns {Promise<Buffer>}      - WAV audio buffer
 */
const textToSpeech = async (text, targetLanguage, maxRetries = 2) => {
  if (!text || typeof text !== 'string') {
    throw new Error('Invalid or empty text input')
  }

  text = text.trim()
  if (text.length === 0) throw new Error('Empty text input')

  // Very short inputs sometimes fail synthesis — pad with a period
  if (text.length < 3 && !text.endsWith('.')) text += '.'

  if (!ttsClient) {
    throw new Error(
      'Google Cloud TTS client not initialized. ' +
      'Set GOOGLE_APPLICATION_CREDENTIALS or GOOGLE_CLOUD_CREDENTIALS_JSON.'
    )
  }

  const localeCode = getLocaleCode(targetLanguage)

  // Return cached audio for an identical (locale, text) request.
  const cacheKey = ttsCacheKey(localeCode, text)
  const cached = ttsCacheGet(cacheKey)
  if (cached) {
    console.log(`[TTS] Cache hit for ${localeCode}: "${text.substring(0, 40)}"`)
    return cached
  }

  let attempts = 0
  let lastError = null

  while (attempts < maxRetries) {
    try {
      console.log(
        `[TTS] Google TTS attempt ${attempts + 1}/${maxRetries} – ` +
        `language: ${localeCode}, text: "${text.substring(0, 50)}${text.length > 50 ? '…' : ''}"`
      )

      const [response] = await ttsClient.synthesizeSpeech({
        input: { text },
        voice: {
          languageCode: localeCode,
          ssmlGender: 'FEMALE'
          // Google automatically picks the best available (Neural2 → WaveNet → Standard)
          // voice for the language. No need to hard-code voice names.
        },
        audioConfig: {
          audioEncoding: 'LINEAR16', // Raw PCM — we wrap in WAV below
          sampleRateHertz: WAV_SAMPLE_RATE
        }
      })

      if (!response || !response.audioContent || response.audioContent.length === 0) {
        throw new Error('Empty audioContent in TTS response')
      }

      const pcmBuffer = Buffer.from(response.audioContent)
      const wavBuffer = buildWavBuffer(pcmBuffer)

      console.log(
        `[TTS] Synthesised successfully: ${pcmBuffer.length} PCM bytes → ${wavBuffer.length} WAV bytes`
      )
      ttsCacheSet(cacheKey, wavBuffer)
      return wavBuffer
    } catch (error) {
      lastError = error
      attempts++
      console.error(`[TTS] Attempt ${attempts}/${maxRetries} failed:`, error.message)

      if (attempts < maxRetries) {
        // Fast retry — for real-time call use, waiting more than ~1 s is
        // worse than dropping the sentence. 400 ms × 2 ≈ 1.2 s worst case.
        const delay = Math.min(400 * attempts, 1000)
        console.log(`[TTS] Retrying in ${delay} ms…`)
        await new Promise(resolve => setTimeout(resolve, delay))
      }
    }
  }

  throw lastError || new Error('Text-to-speech failed after all attempts')
}

module.exports = {
  textToSpeech,
  testSpeechConnection,
  testAzureSpeechConnection // backward-compat alias
}
