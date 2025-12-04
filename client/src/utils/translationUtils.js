/**
 * Translation utilities for managing message translations
 */

// Cache for translation preferences
const translationPreferences = {
  autoTranslate: false,
  preferredLanguages: new Set(['en']),
  cacheTranslations: true
};

// Local storage keys
const STORAGE_KEYS = {
  AUTO_TRANSLATE: 'vaani_auto_translate',
  TRANSLATION_CACHE: 'vaani_translation_cache',
  PREFERRED_LANGUAGES: 'vaani_preferred_languages'
};

/**
 * Get translation preferences from localStorage
 */
export const getTranslationPreferences = () => {
  try {
    const autoTranslate = localStorage.getItem(STORAGE_KEYS.AUTO_TRANSLATE) === 'true';
    const preferredLanguages = JSON.parse(localStorage.getItem(STORAGE_KEYS.PREFERRED_LANGUAGES) || '["en"]');
    
    return {
      autoTranslate,
      preferredLanguages: new Set(preferredLanguages),
      cacheTranslations: true
    };
  } catch (error) {
    console.error('Error loading translation preferences:', error);
    return translationPreferences;
  }
};

/**
 * Save translation preferences to localStorage
 */
export const saveTranslationPreferences = (preferences) => {
  try {
    localStorage.setItem(STORAGE_KEYS.AUTO_TRANSLATE, preferences.autoTranslate.toString());
    localStorage.setItem(STORAGE_KEYS.PREFERRED_LANGUAGES, JSON.stringify([...preferences.preferredLanguages]));
  } catch (error) {
    console.error('Error saving translation preferences:', error);
  }
};

/**
 * Get cached translation
 */
export const getCachedTranslation = (messageId, targetLanguage) => {
  try {
    const cache = JSON.parse(localStorage.getItem(STORAGE_KEYS.TRANSLATION_CACHE) || '{}');
    return cache[`${messageId}:${targetLanguage}`];
  } catch (error) {
    console.error('Error getting cached translation:', error);
    return null;
  }
};

/**
 * Cache translation
 */
export const cacheTranslation = (messageId, targetLanguage, translation) => {
  try {
    const cache = JSON.parse(localStorage.getItem(STORAGE_KEYS.TRANSLATION_CACHE) || '{}');
    cache[`${messageId}:${targetLanguage}`] = {
      translation,
      timestamp: Date.now()
    };
    
    // Limit cache size (keep only last 1000 translations)
    const entries = Object.entries(cache);
    if (entries.length > 1000) {
      entries.sort((a, b) => b[1].timestamp - a[1].timestamp);
      const newCache = {};
      entries.slice(0, 1000).forEach(([key, value]) => {
        newCache[key] = value;
      });
      localStorage.setItem(STORAGE_KEYS.TRANSLATION_CACHE, JSON.stringify(newCache));
    } else {
      localStorage.setItem(STORAGE_KEYS.TRANSLATION_CACHE, JSON.stringify(cache));
    }
  } catch (error) {
    console.error('Error caching translation:', error);
  }
};

/**
 * Check if message needs translation
 */
export const messageNeedsTranslation = (message, preferredLanguage) => {
  if (!message || !message.content) return false;
  
  // Check if already translated to preferred language
  if (message.translations && 
      typeof message.translations === 'object' && 
      message.translations[preferredLanguage]) {
    return false;
  }
  
  // Check if message is already in preferred language
  if (message.originalLanguage === preferredLanguage) {
    return false;
  }
  
  return true;
};

/**
 * Get display text for message based on translation preferences
 */
export const getMessageDisplayText = (message, preferredLanguage, translatedMessages = new Map()) => {
  const baseContent = message.content || '';
  const originalContent = message.originalContent || baseContent;
  
  // Check for translated content from state first, then from message object
  const stateTranslation = translatedMessages.get(message._id);
  const translatedContent = 
    stateTranslation ||
    message.translatedContent ||
    (message.translations &&
     typeof message.translations === 'object' &&
     message.translations[preferredLanguage]) ||
    null;
  
  return {
    displayText: translatedContent || baseContent || originalContent,
    originalContent,
    translatedContent,
    showOriginal: translatedContent && originalContent && translatedContent !== originalContent
  };
};

/**
 * Format language direction label
 */
export const formatLanguageDirection = (fromLanguage, toLanguage) => {
  const from = (fromLanguage || 'auto').toUpperCase();
  const to = toLanguage.toUpperCase();
  return `${from} → ${to}`;
};

/**
 * Batch messages for efficient translation
 */
export const batchMessagesForTranslation = (messages, preferredLanguage, batchSize = 10) => {
  const messagesToTranslate = messages.filter(msg => 
    messageNeedsTranslation(msg, preferredLanguage)
  );
  
  const batches = [];
  for (let i = 0; i < messagesToTranslate.length; i += batchSize) {
    batches.push({
      messages: messagesToTranslate.slice(i, i + batchSize),
      messageIds: messagesToTranslate.slice(i, i + batchSize).map(msg => msg._id)
    });
  }
  
  return batches;
};

export default {
  getTranslationPreferences,
  saveTranslationPreferences,
  getCachedTranslation,
  cacheTranslation,
  messageNeedsTranslation,
  getMessageDisplayText,
  formatLanguageDirection,
  batchMessagesForTranslation
};