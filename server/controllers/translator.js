const axios = require('axios')

// Get supported languages
const AZURE_TRANSLATOR_KEY = process.env.AZURE_TRANSLATOR_KEY
const AZURE_TRANSLATOR_REGION = process.env.AZURE_TRANSLATOR_REGION
const AZURE_TRANSLATOR_ENDPOINT =
  'https://api.cognitive.microsofttranslator.com'

// ===== OPTIMIZATION: Reuse axios instance with connection pooling =====
const https = require('https')

const httpsAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 30000,
  maxSockets: 50,
  maxFreeSockets: 10,
  timeout: 60000,
  freeSocketTimeout: 30000
})

const translatorClient = axios.create({
  baseURL: AZURE_TRANSLATOR_ENDPOINT,
  headers: {
    'Ocp-Apim-Subscription-Key': AZURE_TRANSLATOR_KEY,
    'Ocp-Apim-Subscription-Region': AZURE_TRANSLATOR_REGION
  },
  timeout: 10000,
  httpsAgent,
  maxRedirects: 0
})

console.log('[Translator Controller] HTTP connection pooling enabled')

// Get supported languages from Azure Translator
exports.getLanguages = async (req, res) => {
  try {
    const response = await translatorClient.get('/languages', {
      params: {
        'api-version': '3.0'
      }
    })

    // Filter and format the languages
    // Only include languages with strong Azure Speech capabilities (STT + TTS)
    const SPEECH_SUPPORTED_LANGUAGES = new Set([
      'af', 'am', 'ar', 'bg', 'bn', 'bs', 'ca', 'cs', 'cy', 'da', 'de', 'el', 'en', 'es',
      'et', 'eu', 'fa', 'fi', 'fil', 'fr', 'ga', 'gl', 'gu', 'he', 'hi', 'hr', 'hu', 'id',
      'is', 'it', 'ja', 'jv', 'ka', 'kk', 'km', 'kn', 'ko', 'lo', 'lt', 'lv', 'mk', 'ml',
      'mn', 'mr', 'ms', 'mt', 'my', 'nb', 'ne', 'nl', 'no', 'pa', 'pl', 'ps', 'pt', 'ro',
      'ru', 'sk', 'sl', 'so', 'sq', 'sr', 'su', 'sv', 'sw', 'ta', 'te', 'th', 'tr', 'uk',
      'ur', 'uz', 'vi', 'zu'
    ]);

    const languages = {}
    Object.entries(response.data.translation).forEach(([code, details]) => {
      const baseCode = code.toLowerCase().split('-')[0];
      
      const isChinese = code.toLowerCase().startsWith('zh');
      
      if (SPEECH_SUPPORTED_LANGUAGES.has(baseCode) || isChinese) {
        languages[code] = {
          name: details.name,
          nativeName: details.nativeName,
          dir: details.dir
        }
      }
    })

    res.json(languages)
  } catch (error) {
    console.error('Error fetching languages from Azure:', error)
    res
      .status(500)
      .json({ error: 'Failed to fetch languages from Azure Translator' })
  }
}

// Translate text using Azure Translator
exports.translateText = async (req, res) => {
  try {
    const { text, targetLanguage } = req.body

    if (!text || !targetLanguage) {
      return res
        .status(400)
        .json({ error: 'Text and target language are required' })
    }

    const response = await translatorClient.post(
      '/translate',
      [{ Text: text }],
      {
        params: {
          'api-version': '3.0',
          to: targetLanguage
        },
        headers: {
          'Content-type': 'application/json'
        }
      }
    )

    const translatedText = response.data[0]?.translations[0]?.text

    res.json({
      text: translatedText,
      to: targetLanguage
    })
  } catch (error) {
    console.error(
      'Error translating text:',
      error.response?.data || error.message
    )
    res.status(500).json({ error: 'Failed to translate text' })
  }
}
