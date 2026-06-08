// Thin wrapper around the shared translator.js used by chat messages.
// Keeps the same exported function signature as before so messageHandler.js
// doesn't need to change.

const { translateText } = require('./translator')

/**
 * Translates a single chat message into the target language.
 * Returns the original text unchanged on any failure (chat must never block
 * delivery on a translation error).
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
    const translation = await translateText(text, 'auto', targetLang)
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
