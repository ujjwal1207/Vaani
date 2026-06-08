// Two tiers of language support:
//   VOICE  — STT + Translate + TTS all available (works in calls)
//   TEXT   — Translate available (works in chat / message translation)
//
// VOICE is a strict subset of TEXT. Call UI uses VOICE; message/translation UI uses TEXT.

export const VOICE_LANGUAGE_OPTIONS = [
  // Indian
  { value: 'en', label: 'English', nativeName: 'English' },
  { value: 'hi', label: 'Hindi', nativeName: 'हिन्दी' },
  { value: 'bn', label: 'Bengali', nativeName: 'বাংলা' },
  { value: 'te', label: 'Telugu', nativeName: 'తెలుగు' },
  { value: 'mr', label: 'Marathi', nativeName: 'मराठी' },
  { value: 'ta', label: 'Tamil', nativeName: 'தமிழ்' },
  { value: 'gu', label: 'Gujarati', nativeName: 'ગુજરાતી' },
  { value: 'kn', label: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  { value: 'ml', label: 'Malayalam', nativeName: 'മലയാളം' },
  { value: 'pa', label: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ' },
  { value: 'ur', label: 'Urdu', nativeName: 'اردو' },
  // International — STT+TTS confirmed
  { value: 'es', label: 'Spanish', nativeName: 'Español' },
  { value: 'fr', label: 'French', nativeName: 'Français' },
  { value: 'de', label: 'German', nativeName: 'Deutsch' },
  { value: 'it', label: 'Italian', nativeName: 'Italiano' },
  { value: 'pt', label: 'Portuguese', nativeName: 'Português' },
  { value: 'ru', label: 'Russian', nativeName: 'Русский' },
  { value: 'ja', label: 'Japanese', nativeName: '日本語' },
  { value: 'ko', label: 'Korean', nativeName: '한국어' },
  { value: 'zh', label: 'Chinese', nativeName: '中文' },
  { value: 'ar', label: 'Arabic', nativeName: 'العربية' },
  { value: 'nl', label: 'Dutch', nativeName: 'Nederlands' },
  { value: 'sv', label: 'Swedish', nativeName: 'Svenska' },
  { value: 'no', label: 'Norwegian', nativeName: 'Norsk' },
  { value: 'da', label: 'Danish', nativeName: 'Dansk' },
  { value: 'fi', label: 'Finnish', nativeName: 'Suomi' },
  { value: 'pl', label: 'Polish', nativeName: 'Polski' },
  { value: 'tr', label: 'Turkish', nativeName: 'Türkçe' },
  { value: 'id', label: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  { value: 'vi', label: 'Vietnamese', nativeName: 'Tiếng Việt' },
  { value: 'th', label: 'Thai', nativeName: 'ไทย' },
  { value: 'cs', label: 'Czech', nativeName: 'Čeština' },
  { value: 'el', label: 'Greek', nativeName: 'Ελληνικά' },
  { value: 'hu', label: 'Hungarian', nativeName: 'Magyar' },
  { value: 'ro', label: 'Romanian', nativeName: 'Română' },
  { value: 'uk', label: 'Ukrainian', nativeName: 'Українська' },
  { value: 'fil', label: 'Filipino', nativeName: 'Filipino' },
  { value: 'ms', label: 'Malay', nativeName: 'Bahasa Melayu' },
];

// Text-only additions (translation works, but no STT/TTS voice pipeline)
const TEXT_ONLY_OPTIONS = [
  // Indian (translate-only)
  { value: 'as', label: 'Assamese', nativeName: 'অসমীয়া' },
  { value: 'or', label: 'Odia', nativeName: 'ଓଡ଼ିଆ' },
  { value: 'ne', label: 'Nepali', nativeName: 'नेपाली' },
  { value: 'si', label: 'Sinhala', nativeName: 'සිංහල' },
  { value: 'sa', label: 'Sanskrit', nativeName: 'संस्कृतम्' },
  { value: 'kok', label: 'Konkani', nativeName: 'कोंकणी' },
  { value: 'mai', label: 'Maithili', nativeName: 'मैथिली' },
  { value: 'bho', label: 'Bhojpuri', nativeName: 'भोजपुरी' },
  { value: 'doi', label: 'Dogri', nativeName: 'डोगरी' },
  { value: 'ks', label: 'Kashmiri', nativeName: 'कॉशुर' },
  { value: 'sd', label: 'Sindhi', nativeName: 'سنڌي' },
  // International (translate-only)
  { value: 'he', label: 'Hebrew', nativeName: 'עברית' },
  { value: 'sk', label: 'Slovak', nativeName: 'Slovenčina' },
  { value: 'bg', label: 'Bulgarian', nativeName: 'Български' },
  { value: 'ca', label: 'Catalan', nativeName: 'Català' },
  { value: 'sr', label: 'Serbian', nativeName: 'Српски' },
  { value: 'hr', label: 'Croatian', nativeName: 'Hrvatski' },
  { value: 'sl', label: 'Slovenian', nativeName: 'Slovenščina' },
  { value: 'lt', label: 'Lithuanian', nativeName: 'Lietuvių' },
  { value: 'lv', label: 'Latvian', nativeName: 'Latviešu' },
  { value: 'et', label: 'Estonian', nativeName: 'Eesti' },
  { value: 'af', label: 'Afrikaans', nativeName: 'Afrikaans' },
  { value: 'sw', label: 'Swahili', nativeName: 'Kiswahili' },
  { value: 'fa', label: 'Persian', nativeName: 'فارسی' },
];

export const TEXT_LANGUAGE_OPTIONS = [...VOICE_LANGUAGE_OPTIONS, ...TEXT_ONLY_OPTIONS]
  .slice()
  .sort((a, b) => a.label.localeCompare(b.label));

export const VOICE_LANGUAGE_CODES = new Set(VOICE_LANGUAGE_OPTIONS.map((o) => o.value));
export const TEXT_LANGUAGE_CODES = new Set(TEXT_LANGUAGE_OPTIONS.map((o) => o.value));

// Back-compat: existing callers import these names
export const SUPPORTED_LANGUAGE_CODES = TEXT_LANGUAGE_CODES;
export const FALLBACK_LANGUAGE_OPTIONS = TEXT_LANGUAGE_OPTIONS;

export const isVoiceSupported = (language) => {
  const normalized = String(language || '').toLowerCase().split('-')[0];
  return VOICE_LANGUAGE_CODES.has(normalized);
};

export const normalizeSupportedLanguageCode = (language) => {
  const normalized = String(language || 'en').toLowerCase().split('-')[0];
  return TEXT_LANGUAGE_CODES.has(normalized) ? normalized : 'en';
};

export const normalizeVoiceLanguageCode = (language) => {
  const normalized = String(language || 'en').toLowerCase().split('-')[0];
  return VOICE_LANGUAGE_CODES.has(normalized) ? normalized : 'en';
};
