/**
 * Translation utilities for managing message translations.
 *
 * Trimmed to what MessageSection actually imports. The removed helpers
 * (getTranslationPreferences / saveTranslationPreferences /
 * getCachedTranslation / cacheTranslation / batchMessagesForTranslation, plus
 * a default export nobody imported) built a localStorage preference store and
 * translation cache that no component ever read — translation state lives in
 * TranslationContext and the server-side cache in utils/translator.js.
 */

/**
 * Get display text for message based on translation preferences
 */
export const getMessageDisplayText = (message, preferredLanguage, translatedMessages = new Map()) => {
  const baseContent = message.content || '';
  const originalContent = message.originalContent || baseContent;

  // Only use explicit, user-triggered translations stored in local UI state.
  // This keeps incoming messages in their original form until the user clicks translate.
  const translatedContent = translatedMessages.get(message._id) || null;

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
