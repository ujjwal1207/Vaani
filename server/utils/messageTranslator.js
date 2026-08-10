// Thin wrapper around the shared translator.js used by chat messages.
// Keeps the same exported function signature as before so messageHandler.js
// doesn't need to change.

const { translateText } = require('./translator')

// messageHandler awaits this before persisting and emitting the message, so a
// slow translation is a slow chat. The Google client retries transient errors
// (quota, 5xx) with backoff internally — a rate-limited project was taking
// ~18s to finally reject, during which the message simply did not arrive.
// Cap it: past this point we ship the original text.
const TRANSLATION_TIMEOUT_MS = parseInt(process.env.MESSAGE_TRANSLATION_TIMEOUT_MS || 5000, 10)

const withTimeout = (promise, ms) => {
  let timer
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`translation timed out after ${ms}ms`)), ms)
    })
  ])
}

/**
 * Translates a single chat message into the target language.
 * Returns the original text unchanged on any failure or timeout (chat must
 * never block delivery on a translation error).
 *
 * @param {string} text
 * @param {string} targetLang  short code ('hi') or BCP-47 ('hi-IN')
 * @returns {Promise<string>}
 */
const translateMessageText = async (text, targetLang) => {
  try {
    if (!text) return ''
    if (!text.trim()) return text

    // No need to translate when the target is missing
    if (!targetLang) return text

    // Source language is unknown for chat (could be anything) — pass 'auto'
    // so Google detects it server-side.
    const translation = await withTimeout(
      translateText(text, 'auto', targetLang),
      TRANSLATION_TIMEOUT_MS
    )
    if (translation && typeof translation === 'string') {
      console.log(`[Translate] Translated to ${targetLang}: "${translation.substring(0, 50)}${translation.length > 50 ? '…' : ''}"`)
      return translation
    }
    return text
  } catch (error) {
    console.error('[Translate] Message translation error:', error.message || error)
    return text || ''
  }
}

module.exports = { translateMessageText }
