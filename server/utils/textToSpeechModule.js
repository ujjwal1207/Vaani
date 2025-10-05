const sdk = require('microsoft-cognitiveservices-speech-sdk')
const path = require('path')
const fs = require('fs')
const os = require('os')

// Azure Speech Service configuration
const SPEECH_KEY = process.env.AZURE_SPEECH_KEY
const SPEECH_REGION = process.env.AZURE_SPEECH_REGION
const SPEECH_ENDPOINT =
  process.env.AZURE_SPEECH_ENDPOINT ||
  `https://${SPEECH_REGION}.api.cognitive.microsoft.com/sts/v1.0/issuetoken`

// Log configuration on startup (with masked key for security)
console.log('Azure Speech Service Configuration (Text-to-Speech):')
console.log('Region:', SPEECH_REGION)
console.log('Endpoint:', SPEECH_ENDPOINT)
console.log(
  'Key:',
  SPEECH_KEY ? '****' + SPEECH_KEY.slice(-4) : 'Not configured'
)

// Validate credentials
if (!SPEECH_KEY || !SPEECH_REGION) {
  console.error('Azure Speech Service credentials not configured!')
}

// Updated language to voice mapping with more Indian languages
const voiceMap = {
  en: 'en-US-JennyNeural',
  hi: 'hi-IN-SwaraNeural',
  es: 'es-ES-ElviraNeural',
  fr: 'fr-FR-DeniseNeural',
  de: 'de-DE-KatjaNeural',
  it: 'it-IT-ElsaNeural',
  ja: 'ja-JP-NanamiNeural',
  ko: 'ko-KR-SunHiNeural',
  pt: 'pt-BR-FranciscaNeural',
  ru: 'ru-RU-SvetlanaNeural',
  zh: 'zh-CN-XiaoxiaoNeural',
  ar: 'ar-SA-ZariyahNeural',
  cs: 'cs-CZ-VlastaNeural',
  da: 'da-DK-ChristelNeural',
  nl: 'nl-NL-ColetteNeural',
  fi: 'fi-FI-NooraNeural',
  el: 'el-GR-AthinaNeural',
  he: 'he-IL-HilaNeural',
  hu: 'hu-HU-NoemiNeural',
  id: 'id-ID-GadisNeural',
  ms: 'ms-MY-YasminNeural',
  nb: 'nb-NO-IselinNeural',
  pl: 'pl-PL-ZofiaNeural',
  ro: 'ro-RO-AlinaNeural',
  sk: 'sk-SK-ViktoriaNeural',
  sl: 'sl-SI-PetraNeural',
  sv: 'sv-SE-SofieNeural',
  ta: 'ta-IN-PallaviNeural',
  te: 'te-IN-ShrutiNeural',
  th: 'th-TH-AcharaNeural',
  tr: 'tr-TR-EmelNeural',
  uk: 'uk-UA-PolinaNeural',
  vi: 'vi-VN-HoaiMyNeural',
  af: 'af-ZA-AdriNeural',
  bg: 'bg-BG-KalinaNeural',
  fil: 'fil-PH-BlessicaNeural',
  ca: 'ca-ES-AlbaNeural',
  cy: 'cy-GB-NiaNeural',
  // Adding more Indian languages
  bn: 'bn-IN-TanishaaNeural', // Bengali
  gu: 'gu-IN-DhwaniNeural', // Gujarati
  kn: 'kn-IN-SapnaNeural', // Kannada
  ml: 'ml-IN-SobhanaNeural', // Malayalam
  mr: 'mr-IN-AarohiNeural', // Marathi
  or: 'or-IN-SwaraNeural', // Odia
  pa: 'pa-IN-VaaniNeural', // Punjabi
  sa: 'sa-IN-ShrutiNeural', // Sanskrit
  ur: 'ur-IN-GulNeural', // Urdu
  ta: 'ta-IN-PallaviNeural', // Tamil
  te: 'te-IN-ShrutiNeural', // Telugu
  // Additional Indian languages for the voiceMap
  as: 'as-IN-DiptiNeural', // Assamese
  brx: 'brx-IN-KamalNeural', // Bodo
  doi: 'doi-IN-PreetamNeural', // Dogri
  gom: 'gom-IN-AnamikaNeural', // Konkani (Goan)
  kok: 'kok-IN-JasmineNeural', // Konkani
  kas: 'kas-IN-RafikaNeural', // Kashmiri
  sd: 'sd-IN-KalpenNeural', // Sindhi
  si: 'si-LK-ThiliniNeural', // Sinhala
  ne: 'ne-NP-HemkalaNeural', // Nepali
  mai: 'mai-IN-ShiwaniNeural', // Maithili
  mni: 'mni-IN-OinaNeural' // Manipuri
}

// ===== SDK INSTANCE POOLING FOR TTS =====
// Speech Config Pool for TTS - Reuse configs to avoid recreation overhead
const ttsConfigPool = {
  configs: new Map(), // voice -> config
  maxAge: 600000, // 10 minutes

  get (voiceName) {
    if (this.configs.has(voiceName)) {
      const { config, created } = this.configs.get(voiceName)
      if (Date.now() - created < this.maxAge) {
        console.log(`[TTS Pool] Reusing speech config for ${voiceName}`)
        return config
      }
      this.configs.delete(voiceName)
    }
    return null
  },

  set (voiceName, config) {
    this.configs.set(voiceName, {
      config,
      created: Date.now()
    })
    console.log(`[TTS Pool] Cached speech config for ${voiceName}`)
  },

  cleanup () {
    const now = Date.now()
    let cleaned = 0
    for (const [key, { created }] of this.configs.entries()) {
      if (now - created > this.maxAge) {
        this.configs.delete(key)
        cleaned++
      }
    }
    if (cleaned > 0) {
      console.log(`[TTS Pool] Cleaned ${cleaned} expired speech configs`)
    }
  }
}

// Cleanup old configs every 5 minutes
setInterval(() => ttsConfigPool.cleanup(), 300000)

// Preload common language configs at startup for faster first requests
const preloadCommonConfigs = () => {
  const commonLanguages = ['en', 'es', 'hi', 'fr', 'de', 'zh', 'ja']
  console.log('[TTS Pool] Preloading common language configs...')

  commonLanguages.forEach(lang => {
    const voiceName = getVoiceFromLanguage(lang)
    if (voiceName && !ttsConfigPool.get(voiceName)) {
      try {
        const config = sdk.SpeechConfig.fromSubscription(
          SPEECH_KEY,
          SPEECH_REGION
        )
        config.speechSynthesisVoiceName = voiceName
        config.speechSynthesisOutputFormat =
          sdk.SpeechSynthesisOutputFormat.Riff16Khz16BitMonoPcm
        ttsConfigPool.set(voiceName, config)
      } catch (err) {
        console.warn(
          `[TTS Pool] Failed to preload config for ${lang}:`,
          err.message
        )
      }
    }
  })

  console.log(
    `[TTS Pool] Preloaded ${ttsConfigPool.configs.size} language configs`
  )
}

// Preload after a short delay to not block startup
setTimeout(preloadCommonConfigs, 2000)

/**
 * Get voice name based on language code
 * @param {string} languageCode - Language code
 * @returns {string|null} - Corresponding voice name or null if not found
 */
const getVoiceFromLanguage = languageCode => {
  if (!languageCode) return null

  // Extract the first part of the language code (e.g., 'en' from 'en-US')
  const code = languageCode.toLowerCase().split('-')[0]
  return voiceMap[code] || null
}

/**
 * Testing the Azure Speech Service connection
 * Returns true if connection is successful, false otherwise
 */
const testAzureSpeechConnection = async () => {
  try {
    if (!SPEECH_KEY || !SPEECH_REGION) {
      console.error(
        'Azure Speech Service credentials not configured for connection test'
      )
      return false
    }

    const speechConfig = sdk.SpeechConfig.fromSubscription(
      SPEECH_KEY,
      SPEECH_REGION
    )
    speechConfig.speechSynthesisVoiceName = 'en-US-JennyNeural'

    // Create a simple test synthesizer
    const synthesizer = new sdk.SpeechSynthesizer(speechConfig)

    // Test with a very short text
    const result = await new Promise((resolve, reject) => {
      synthesizer.speakTextAsync(
        'Test',
        result => {
          synthesizer.close()
          resolve(result)
        },
        error => {
          synthesizer.close()
          reject(error)
        }
      )
    })

    return (
      result && result.reason === sdk.ResultReason.SynthesizingAudioCompleted
    )
  } catch (error) {
    console.error('Azure Speech Service connection test failed:', error)
    return false
  }
}

/**
 * Converts text to speech using Azure Speech Services
 * @param {string} text - Text to convert to speech
 * @param {string} targetLanguage - Target language code
 * @returns {Promise<ArrayBuffer>} - Synthesized audio data
 */
const textToSpeech = async (text, targetLanguage, maxRetries = 3) => {
  // Input validation and normalization
  if (!text || typeof text !== 'string') {
    throw new Error('Invalid or empty text input')
  }

  // Ensure text has meaningful content
  text = text.trim()
  if (text.length === 0) {
    throw new Error('Empty text input')
  }

  // For very short inputs, add a period to ensure proper synthesis
  if (text.length < 3 && !text.endsWith('.')) {
    text = text + '.'
  }

  let attempts = 0
  let lastError = null

  // Pre-test Azure connection if this is the first attempt
  if (attempts === 0) {
    try {
      const connectionOk = await testAzureSpeechConnection()
      if (!connectionOk) {
        console.warn(
          'Azure Speech Service connection test failed before synthesis'
        )
      } else {
        console.log('Azure Speech Service connection test successful')
      }
    } catch (error) {
      console.error('Error testing Azure connection:', error)
    }
  }

  while (attempts < maxRetries) {
    try {
      console.log(`Text-to-speech attempt ${attempts + 1}/${maxRetries}:`, {
        targetLanguage,
        textLength: text.length,
        text: text.substring(0, 50) + (text.length > 50 ? '...' : '') // Log first 50 chars
      })

      if (!SPEECH_KEY || !SPEECH_REGION) {
        throw new Error('Azure Speech Service credentials not configured')
      }

      // Standardize the target language code (to support both 'en' and 'en-US' formats)
      const standardizedLanguage = targetLanguage || 'en-US'
      const voiceName = getVoiceFromLanguage(standardizedLanguage)

      if (!voiceName) {
        console.warn(
          `No voice found for language: ${standardizedLanguage}, falling back to English`
        )
      }

      const finalVoiceName = voiceName || 'en-US-JennyNeural'

      // Try to get cached speech config first
      let speechConfig = ttsConfigPool.get(finalVoiceName)

      if (!speechConfig) {
        console.log(`[TTS] Creating new speech config for ${finalVoiceName}`)
        speechConfig = sdk.SpeechConfig.fromSubscription(
          SPEECH_KEY,
          SPEECH_REGION
        )

        // Explicitly use the global endpoint to avoid region-specific issues
        speechConfig.setServiceProperty(
          'endpoint',
          SPEECH_ENDPOINT,
          sdk.ServicePropertyChannel.UriQueryParameter
        )

        speechConfig.speechSynthesisVoiceName = finalVoiceName

        // Set audio format to WAV (more reliable)
        speechConfig.speechSynthesisOutputFormat =
          sdk.SpeechSynthesisOutputFormat.Riff16Khz16BitMonoPcm

        // Cache the config for reuse
        ttsConfigPool.set(finalVoiceName, speechConfig)
      }

      // Use in-memory synthesizer instead of file output (OPTIMIZATION #5)
      const synthesizer = new sdk.SpeechSynthesizer(speechConfig, null) // null = no file output

      return await new Promise((resolve, reject) => {
        const timeoutId = setTimeout(() => {
          synthesizer.close()
          reject(new Error('Text-to-speech operation timed out'))
        }, 20000) // Reduced from 30s for faster failure detection

        // Determine the SSML language code
        const ssmlLangCode = standardizedLanguage.includes('-')
          ? standardizedLanguage
          : finalVoiceName
          ? finalVoiceName.split('-').slice(0, 2).join('-')
          : standardizedLanguage + '-' + standardizedLanguage.toUpperCase()

        // Use simpler SSML for better compatibility
        const ssml = `
          <speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${ssmlLangCode}">
            <voice name="${finalVoiceName}">
              ${text
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')}
            </voice>
          </speak>
        `

        synthesizer.speakSsmlAsync(
          ssml,
          result => {
            clearTimeout(timeoutId)
            synthesizer.close()

            if (result && result.audioData) {
              // Direct buffer access - no file I/O (OPTIMIZATION #5)
              const audioBuffer = Buffer.from(result.audioData)
              console.log(
                `[TTS] Audio synthesized successfully: ${audioBuffer.length} bytes`
              )
              resolve(audioBuffer)
            } else {
              reject(new Error('No audio data in result'))
            }
          },
          error => {
            clearTimeout(timeoutId)
            synthesizer.close()
            console.error('[TTS] Synthesis error:', {
              name: error.name,
              message: error.message,
              code: error.code
            })
            reject(error)
          }
        )
      })
    } catch (error) {
      console.error(`Attempt ${attempts + 1} failed:`, {
        error: error.message,
        name: error.name,
        code: error.code,
        details: error.details
      })
      lastError = error
      attempts++

      if (attempts < maxRetries) {
        const backoffDelay = Math.min(1000 * Math.pow(2, attempts), 8000)
        console.log(`Retrying in ${backoffDelay}ms...`)
        await new Promise(resolve => setTimeout(resolve, backoffDelay))
      } else {
        throw (
          lastError ||
          new Error('Text-to-speech failed after multiple attempts')
        )
      }
    }
  }
}

module.exports = {
  textToSpeech,
  testAzureSpeechConnection
}
