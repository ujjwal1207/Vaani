// Shared language mappings to avoid duplication across client and server

// Language code mapping for Speech-to-Text
const languageCodeMap = {
  en: 'en-US',
  hi: 'hi-IN',
  bn: 'bn-IN',
  te: 'te-IN',
  mr: 'mr-IN',
  ta: 'ta-IN',
  gu: 'gu-IN',
  kn: 'kn-IN',
  ml: 'ml-IN',
  pa: 'pa-IN',
  or: 'or-IN',
  as: 'as-IN',
  ur: 'ur-IN',
  sa: 'sa-IN',
  sd: 'sd-IN',
  ne: 'ne-NP',
  si: 'si-LK',
  kok: 'kok-IN',
  doi: 'doi-IN',
  mai: 'mai-IN',
  bho: 'bho-IN',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  zh: 'zh-CN',
  ja: 'ja-JP',
  ar: 'ar-SA',
  pt: 'pt-PT',
  ru: 'ru-RU',
  it: 'it-IT',
  nl: 'nl-NL',
  sv: 'sv-SE',
  no: 'nb-NO',
  da: 'da-DK',
  fi: 'fi-FI',
  pl: 'pl-PL',
  tr: 'tr-TR',
  ko: 'ko-KR'
};

// Language mapping for Text-to-Speech voices
const ttsLanguageMap = {
  en: 'en-US',
  es: 'es-ES',
  hi: 'hi-IN',
  fr: 'fr-FR',
  de: 'de-DE',
  zh: 'zh-CN',
  ja: 'ja-JP',
  ar: 'ar-SA',
  pt: 'pt-PT',
  ru: 'ru-RU',
  it: 'it-IT',
  nl: 'nl-NL',
  sv: 'sv-SE',
  no: 'nb-NO',
  da: 'da-DK',
  fi: 'fi-FI',
  pl: 'pl-PL',
  tr: 'tr-TR',
  ko: 'ko-KR'
};

// Language normalization
const normalizeLanguage = (lang) => {
  if (!lang) return 'en';
  return lang.toLowerCase().replace(/[_-].*$/, '');
};

// Get TTS language code
const getTTSLanguageCode = (targetLanguage) => {
  return ttsLanguageMap[targetLanguage] || `${targetLanguage}-${targetLanguage.toUpperCase()}`;
};

// Get STT language code
const getSTTLanguageCode = (languageCode) => {
  return languageCodeMap[languageCode] || languageCode;
};

module.exports = {
  languageCodeMap,
  ttsLanguageMap,
  normalizeLanguage,
  getTTSLanguageCode,
  getSTTLanguageCode
};