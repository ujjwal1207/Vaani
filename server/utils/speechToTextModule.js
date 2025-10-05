const sdk = require('microsoft-cognitiveservices-speech-sdk')
const { Readable } = require('stream')

// Azure Speech Service configuration
const SPEECH_KEY = process.env.AZURE_SPEECH_KEY
const SPEECH_REGION = process.env.AZURE_SPEECH_REGION

// Language code mapping for Azure Speech Service
const languageCodeMap = {
  en: 'en-US',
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
  pa: 'pa-IN',
  // Indian languages
  mr: 'mr-IN', // Marathi
  bn: 'bn-IN', // Bengali
  gu: 'gu-IN', // Gujarati
  kn: 'kn-IN', // Kannada
  ml: 'ml-IN', // Malayalam
  or: 'or-IN', // Odia/Oriya
  ta: 'ta-IN', // Tamil
  te: 'te-IN', // Telugu
  ur: 'ur-IN', // Urdu
  as: 'as-IN', // Assamese
  sa: 'sa-IN', // Sanskrit
  sd: 'sd-IN', // Sindhi
  ne: 'ne-NP', // Nepali
  si: 'si-LK', // Sinhala
  kok: 'kok-IN', // Konkani
  doi: 'doi-IN', // Dogri
  mai: 'mai-IN', // Maithili
  bho: 'bho-IN' // Bhojpuri
}

// Cache for validated language codes
const validatedLanguageCache = new Map()

// ===== SDK INSTANCE POOLING =====
// Speech Config Pool - Reuse configs to avoid recreation overhead
const speechConfigPool = {
  configs: new Map(), // language -> config
  maxAge: 600000, // 10 minutes

  get (language) {
    const key = language
    if (this.configs.has(key)) {
      const { config, created } = this.configs.get(key)
      if (Date.now() - created < this.maxAge) {
        console.log(`[STT Pool] Reusing speech config for ${language}`)
        return config
      }
      this.configs.delete(key)
    }
    return null
  },

  set (language, config) {
    this.configs.set(language, {
      config,
      created: Date.now()
    })
    console.log(`[STT Pool] Cached speech config for ${language}`)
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
      console.log(`[STT Pool] Cleaned ${cleaned} expired speech configs`)
    }
  }
}

// Cleanup old configs every 5 minutes
setInterval(() => speechConfigPool.cleanup(), 300000)

// Optimize WAV format validation with minimal checks
const isValidWavFormat = buffer => {
  if (buffer.length < 44) {
    console.warn('[STT] Audio buffer too small for WAV format:', buffer.length)
    return false
  }

  const riffHeader = buffer.slice(0, 4).toString('ascii')
  const waveHeader = buffer.slice(8, 12).toString('ascii')

  if (riffHeader !== 'RIFF') {
    console.warn(`[STT] Invalid RIFF header: "${riffHeader}" (expected "RIFF")`)
    return false
  }

  if (waveHeader !== 'WAVE') {
    console.warn(`[STT] Invalid WAVE header: "${waveHeader}" (expected "WAVE")`)
    return false
  }

  // Log WAV format details
  const audioFormat = buffer.readUInt16LE(20)
  const numChannels = buffer.readUInt16LE(22)
  const sampleRate = buffer.readUInt32LE(24)
  const bitsPerSample = buffer.readUInt16LE(34)

  console.log(
    `[STT] WAV format - Channels: ${numChannels}, Sample Rate: ${sampleRate}, Bits: ${bitsPerSample}, Format: ${audioFormat}`
  )

  // Azure Speech Service expects 16kHz, 16-bit, mono PCM
  if (sampleRate !== 16000) {
    console.warn(
      `[STT] Sample rate ${sampleRate}Hz is not optimal (expected 16000Hz)`
    )
  }

  if (bitsPerSample !== 16) {
    console.warn(
      `[STT] Bit depth ${bitsPerSample} is not optimal (expected 16-bit)`
    )
  }

  if (numChannels !== 1) {
    console.warn(
      `[STT] Audio has ${numChannels} channels (mono expected for best results)`
    )
  }

  return true
}

// Validate and map language code
const getValidLanguageCode = languageCode => {
  // Check cache first
  if (validatedLanguageCache.has(languageCode)) {
    return validatedLanguageCache.get(languageCode)
  }

  const mappedCode = languageCodeMap[languageCode] || languageCode

  try {
    // Only create config object if we need to validate - lightweight validation
    const tempConfig = sdk.SpeechConfig.fromSubscription(
      SPEECH_KEY,
      SPEECH_REGION
    )
    tempConfig.speechRecognitionLanguage = mappedCode

    // Cache the result
    validatedLanguageCache.set(languageCode, mappedCode)
    return mappedCode
  } catch (error) {
    throw new Error(`Unsupported language code: ${languageCode}`)
  }
}

const speechToText = async (audioData, sourceLanguage, maxRetries = 2) => {
  // Quick validation before any processing
  if (!audioData || audioData.length < 44) {
    throw new Error('Invalid audio data')
  }

  if (!isValidWavFormat(audioData)) {
    throw new Error('Invalid WAV format')
  }

  // Validate language code once
  try {
    sourceLanguage = getValidLanguageCode(sourceLanguage)
  } catch (error) {
    console.error('Language validation error:', error)
    throw error
  }

  let attempts = 0
  let lastError = null
  const retryDelay = 100 // Reduced retry delay

  while (attempts < maxRetries) {
    let recognizer = null
    try {
      // Try to get cached speech config first
      let speechConfig = speechConfigPool.get(sourceLanguage)

      if (!speechConfig) {
        console.log(`[STT] Creating new speech config for ${sourceLanguage}`)
        speechConfig = sdk.SpeechConfig.fromSubscription(
          SPEECH_KEY,
          SPEECH_REGION
        )
        speechConfig.speechRecognitionLanguage = sourceLanguage
        speechConfig.enableDictation()

        // Cache the config for reuse
        speechConfigPool.set(sourceLanguage, speechConfig)
      }

      // Optimize audio configuration
      const pushStream = sdk.AudioInputStream.createPushStream()
      const audioConfig = sdk.AudioConfig.fromStreamInput(pushStream)

      recognizer = new sdk.SpeechRecognizer(speechConfig, audioConfig)

      // Write audio data to stream with larger chunks for better performance
      const chunkSize = 16384 // Doubled chunk size
      let offset = 44 // Skip WAV header

      // Process in background to not block the main thread
      setTimeout(() => {
        for (let i = offset; i < audioData.length; i += chunkSize) {
          const chunk = audioData.slice(
            i,
            Math.min(i + chunkSize, audioData.length)
          )
          pushStream.write(chunk)
        }
        pushStream.close()
      }, 0)

      const result = await new Promise((resolve, reject) => {
        let recognizedText = ''
        let recognitionTimeout
        let hasReceivedAnyResult = false

        recognizer.recognized = (s, e) => {
          hasReceivedAnyResult = true
          console.log(
            `[STT] Recognition result reason: ${
              sdk.ResultReason[e.result.reason]
            }`
          )

          if (e.result.reason === sdk.ResultReason.RecognizedSpeech) {
            const text = e.result.text.trim()
            if (text) {
              console.log(`[STT] Recognized speech: "${text}"`)
              recognizedText += ' ' + text
            } else {
              console.log('[STT] Recognized event but text is empty')
            }
          } else if (e.result.reason === sdk.ResultReason.NoMatch) {
            console.log('[STT] NoMatch reason - speech could not be recognized')
            const noMatchDetail = sdk.NoMatchDetails.fromResult(e.result)
            console.log(
              `[STT] NoMatch details - Reason: ${
                sdk.NoMatchReason[noMatchDetail.reason]
              }`
            )
          }
        }

        recognizer.canceled = (s, e) => {
          console.error(
            `[STT] Recognition canceled - Reason: ${
              sdk.CancellationReason[e.reason]
            }`
          )

          if (e.reason === sdk.CancellationReason.Error) {
            clearTimeout(recognitionTimeout)
            console.error(
              `[STT] Error code: ${e.errorCode}, Error details: ${e.errorDetails}`
            )

            // Check for specific error conditions
            if (e.errorDetails.includes('language') || e.errorCode === 1007) {
              reject(
                new Error(
                  `Unsupported language configuration: ${sourceLanguage}`
                )
              )
            } else {
              reject(new Error(`Recognition error: ${e.errorDetails}`))
            }
          } else {
            console.log('[STT] Recognition canceled but not due to error')
          }

          stopRecognition()
        }

        recognizer.sessionStopped = () => {
          console.log('[STT] Session stopped')
          stopRecognition()
        }

        function stopRecognition () {
          clearTimeout(recognitionTimeout)
          recognizer.stopContinuousRecognitionAsync(
            () => {
              const finalText = recognizedText.trim()
              console.log(
                `[STT] Final recognized text: "${finalText}" (${finalText.length} chars, hasReceivedAnyResult: ${hasReceivedAnyResult})`
              )
              resolve(finalText)
            },
            err => {
              console.error('[STT] Error stopping recognition:', err)
              reject(err)
            }
          )
        }

        // Start recognition
        recognizer.startContinuousRecognitionAsync(
          () => {
            console.log('[STT] Recognition started successfully')
            // Set recognition timeout
            recognitionTimeout = setTimeout(() => {
              const finalText = recognizedText.trim()
              if (!finalText) {
                console.warn('[STT] Recognition timeout - no speech detected')
                if (!hasReceivedAnyResult) {
                  console.warn(
                    '[STT] No recognition events received at all - possible audio format issue'
                  )
                }
              }
              stopRecognition()
            }, 4000) // Reduced timeout for faster processing
          },
          err => {
            console.error('[STT] Failed to start recognition:', err)
            reject(err)
          }
        )
      })

      // Check if result is empty
      if (!result || result.length === 0) {
        console.warn(
          `[STT] Empty result returned for language ${sourceLanguage}, attempt ${
            attempts + 1
          }/${maxRetries}`
        )
        // This is not necessarily an error - might just be silence
        return '' // Return empty string instead of throwing error
      }

      console.log(
        `[STT] Success for language ${sourceLanguage}: "${result.substring(
          0,
          50
        )}..." (${result.length} chars)`
      )
      return result
    } catch (error) {
      lastError = error
      attempts++

      console.error(
        `[STT] Attempt ${attempts}/${maxRetries} failed for ${sourceLanguage}:`,
        error.message
      )

      // Clean up resources properly
      if (recognizer) {
        await new Promise(resolve => {
          recognizer.close(resolve, resolve)
        })
      }

      if (attempts < maxRetries) {
        console.log(`[STT] Retrying in ${retryDelay}ms...`)
        await new Promise(resolve => setTimeout(resolve, retryDelay))
        continue
      }

      console.error(
        `[STT] All ${maxRetries} attempts failed for ${sourceLanguage}`
      )
      throw lastError
    }
  }
}

module.exports = {
  speechToText,
  getValidLanguageCode
}
