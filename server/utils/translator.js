const { Translate } = require('@google-cloud/translate').v2
const dotenv = require('dotenv')
dotenv.config()

// ---------------------------------------------------------------------------
// Google Cloud Translation client
// ---------------------------------------------------------------------------
// Uses the same credentials as Speech/TTS:
//   - GOOGLE_APPLICATION_CREDENTIALS (file path), or
//   - GOOGLE_CLOUD_CREDENTIALS_JSON   (inline JSON)
// ---------------------------------------------------------------------------
const buildClientOptions = () => {
  const jsonCreds = process.env.GOOGLE_CLOUD_CREDENTIALS_JSON
  if (jsonCreds) {
    try {
      const parsed = JSON.parse(jsonCreds)
      return { credentials: parsed, projectId: parsed.project_id }
    } catch (err) {
      console.error('[Translate] Failed to parse GOOGLE_CLOUD_CREDENTIALS_JSON:', err.message)
    }
  }
  return {}
}

let translateClient
try {
  translateClient = new Translate(buildClientOptions())
  console.log('[Translate] Google Cloud Translation client initialized')
} catch (err) {
  console.error('[Translate] Failed to initialize Google Cloud Translate:', err.message)
}

// ---------------------------------------------------------------------------
// Translation result cache (1 hour TTL, LRU-ish eviction)
// ---------------------------------------------------------------------------
const translationCache = new Map()
const CACHE_TTL = 60 * 60 * 1000 // 1 hour
const CACHE_MAX_SIZE = 1000

// Normalize text before hashing so cosmetic differences ("Hello world",
// "  hello world ", "HELLO WORLD") all hit the same cache entry. This
// dramatically boosts hit rate for chat where casing is inconsistent.
const normalizeForCache = text => {
  if (typeof text !== 'string') return ''
  return text.trim().toLowerCase().replace(/\s+/g, ' ')
}

const getCacheKey = (text, sourceLanguage, targetLanguage) =>
  `${sourceLanguage || 'auto'}:${targetLanguage}:${normalizeForCache(text)}`

const cleanCache = () => {
  const now = Date.now()
  for (const [key, { timestamp }] of translationCache.entries()) {
    if (now - timestamp > CACHE_TTL) translationCache.delete(key)
  }
}
setInterval(cleanCache, CACHE_TTL)

const ensureCacheSize = () => {
  if (translationCache.size <= CACHE_MAX_SIZE) return
  const entries = Array.from(translationCache.entries())
  entries.sort((a, b) => a[1].timestamp - b[1].timestamp)
  const removeCount = Math.ceil(CACHE_MAX_SIZE * 0.1)
  for (let i = 0; i < removeCount && i < entries.length; i++) {
    translationCache.delete(entries[i][0])
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const normalizeLang = lang => {
  if (!lang || typeof lang !== 'string') return ''
  // Google Translate accepts both short codes (en, hi) and BCP-47 (en-US, hi-IN).
  // Short codes are simpler and cover everything we need.
  return lang.toLowerCase().split('-')[0]
}

const shouldSkipTranslation = (text, sourceLanguage, targetLanguage) => {
  if (!text || text.trim().length === 0) return true
  const src = normalizeLang(sourceLanguage)
  const tgt = normalizeLang(targetLanguage)
  if (src && tgt && src === tgt) return true
  return false
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
/**
 * Translates a single text from sourceLanguage → targetLanguage.
 * Uses an in-memory cache to skip duplicate requests.
 *
 * @param {string} text
 * @param {string} sourceLanguage  short code ('en') or BCP-47 ('en-US'); 'auto' for detection
 * @param {string} targetLanguage  short code or BCP-47
 * @returns {Promise<string>}
 */
const translateText = async (text, sourceLanguage, targetLanguage) => {
  if (!translateClient) {
    throw new Error(
      'Google Cloud Translate client not initialized. ' +
      'Set GOOGLE_APPLICATION_CREDENTIALS or GOOGLE_CLOUD_CREDENTIALS_JSON.'
    )
  }

  if (shouldSkipTranslation(text, sourceLanguage, targetLanguage)) {
    return text
  }

  const tgt = normalizeLang(targetLanguage)
  const src = sourceLanguage && sourceLanguage !== 'auto'
    ? normalizeLang(sourceLanguage)
    : null

  // Cache lookup
  const cacheKey = getCacheKey(text, src, tgt)
  if (translationCache.has(cacheKey)) {
    const { result, timestamp } = translationCache.get(cacheKey)
    if (Date.now() - timestamp < CACHE_TTL) return result
    translationCache.delete(cacheKey)
  }

  try {
    const options = { to: tgt }
    if (src) options.from = src

    const [translation] = await translateClient.translate(text, options)
    const result = Array.isArray(translation) ? translation[0] : translation

    if (!result || typeof result !== 'string') {
      throw new Error('Invalid translation response')
    }

    translationCache.set(cacheKey, { result, timestamp: Date.now() })
    ensureCacheSize()
    return result
  } catch (error) {
    const errorMessage = error.message || 'Unknown error'
    console.error('[Translate] Translation error:', errorMessage)
    throw new Error(`Translation failed: ${errorMessage}`)
  }
}

/**
 * Batch translates an array of texts.  Cached entries are returned without an
 * API call; the rest go in a single Google Cloud Translate request.
 *
 * @param {string[]} texts
 * @param {string} sourceLanguage
 * @param {string} targetLanguage
 * @returns {Promise<string[]>}
 */
const translateBatch = async (texts, sourceLanguage, targetLanguage) => {
  if (!translateClient) {
    throw new Error('Google Cloud Translate client not initialized')
  }
  if (!Array.isArray(texts) || texts.length === 0) return []

  const tgt = normalizeLang(targetLanguage)
  const src = sourceLanguage && sourceLanguage !== 'auto'
    ? normalizeLang(sourceLanguage)
    : null

  // Same-language short-circuit
  if (src && src === tgt) return texts.slice()

  // Split into "needs API call" vs "already cached / empty"
  const results = new Array(texts.length)
  const toFetch = []
  const toFetchIndices = []

  texts.forEach((text, i) => {
    if (!text || text.trim().length === 0) {
      results[i] = text
      return
    }
    const cacheKey = getCacheKey(text, src, tgt)
    const cached = translationCache.get(cacheKey)
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
      results[i] = cached.result
      return
    }
    toFetch.push(text)
    toFetchIndices.push(i)
  })

  if (toFetch.length === 0) return results

  try {
    const options = { to: tgt }
    if (src) options.from = src

    // Google Translate v2 client accepts an array and returns parallel array
    const [translations] = await translateClient.translate(toFetch, options)
    const normalized = Array.isArray(translations) ? translations : [translations]

    toFetchIndices.forEach((origIdx, fetchIdx) => {
      const translated = normalized[fetchIdx]
      results[origIdx] = translated
      const cacheKey = getCacheKey(toFetch[fetchIdx], src, tgt)
      translationCache.set(cacheKey, { result: translated, timestamp: Date.now() })
    })
    ensureCacheSize()

    return results
  } catch (error) {
    const errorMessage = error.message || 'Unknown error'
    console.error('[Translate] Batch translation error:', errorMessage)
    throw new Error(`Batch translation failed: ${errorMessage}`)
  }
}

module.exports = { translateText, translateBatch }
