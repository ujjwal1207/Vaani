import React, { createContext, useContext, useState, useEffect } from 'react';
import axios from 'axios';
import {
  FALLBACK_LANGUAGE_OPTIONS,
  normalizeSupportedLanguageCode
} from '../constants/supportedLanguages';
import { API_URL } from '../config';

// Create the context
export const TranslationContext = createContext();

// Translation cache to store previously translated text
const translationCache = new Map();

const AVAILABLE_LANGUAGES = FALLBACK_LANGUAGE_OPTIONS.map(({ value, label }) => ({
  value,
  label
}));

// UI translations for common text.
//
// `t()` falls back to the raw key when a string is missing, so anything absent
// here renders to the user as e.g. "welcomeToVaani" or "minutesAgo". Fifteen
// keys used across MessageSection, ContactList and Header were missing and
// were showing up verbatim in the UI — keep this in sync when adding a t() call.
const UI_TRANSLATIONS = {
  en: {
    welcome: 'Welcome',
    welcomeToVaani: 'Welcome to Vaani',
    chat: 'Chat',
    send: 'Send',
    sendMessage: 'Send message',
    typeMessage: 'Type a message...',
    noMessagesYet: 'No messages yet',
    attachFile: 'Attach file',
    search: 'Search',
    language: 'Language',
    you: 'You',
    unknown: 'Unknown',
    isTyping: 'is typing…',
    online: 'Online',
    offline: 'Offline',
    contacts: 'Contacts',
    selectAContact: 'Select a contact to get started',
    selectContactHint: 'Choose a conversation from the sidebar to start chatting.',
    groups: 'Groups',
    groupChat: 'Group Chat',
    logout: 'Logout',
    loading: 'Loading...',
    // Relative timestamps — rendered as "<n> minutesAgo", so these read as
    // suffixes rather than full sentences.
    justNow: 'just now',
    minutesAgo: 'min ago',
    hoursAgo: 'hr ago',
    daysAgo: 'days ago',
    answer: 'Answer',
    decline: 'Decline',
    mute: 'Mute',
    unmute: 'Unmute',
    camera: 'Camera On',
    cameraOff: 'Camera Off',
    endCall: 'End Call',
    incomingCall: 'Incoming Call',
    toggleSidebar: 'Toggle Sidebar',
    translateMessages: 'Translate Messages',
    translating: 'Translating...',
    translated: 'Translated',
    translateAll: 'Translate All',
    showOriginal: 'Show Original',
    hideOriginal: 'Hide Original',
  },
  // Add more languages as needed
};

export const TranslationProvider = ({ children }) => {
  const [currentLanguage, setCurrentLanguage] = useState(() => {
    return normalizeSupportedLanguageCode(localStorage.getItem('preferredLanguage') || 'en');
  });

  // Load saved language preference on mount
  useEffect(() => {
    const savedLanguage = localStorage.getItem('preferredLanguage');
    if (savedLanguage) {
      const normalizedLanguage = normalizeSupportedLanguageCode(savedLanguage);
      setCurrentLanguage(normalizedLanguage);
      localStorage.setItem('preferredLanguage', normalizedLanguage);
    }
  }, []);

  // Save language preference when it changes
  useEffect(() => {
    localStorage.setItem('preferredLanguage', currentLanguage);
  }, [currentLanguage]);

  // Function to change the current language
  const changeLanguage = async (language) => {
    try {
      const normalizedLanguage = normalizeSupportedLanguageCode(language);

      // Get the auth token
      const token = localStorage.getItem('token');
      if (!token) {
        console.error('No auth token found');
        return false;
      }

      // Update language preference in the backend
      await axios.put(
        `${API_URL}/api/auth/language`,
        { language: normalizedLanguage },
        {
          headers: {
            'x-auth-token': token
          }
        }
      );

      // Update local state and storage
      setCurrentLanguage(normalizedLanguage);
      localStorage.setItem('preferredLanguage', normalizedLanguage);
      
      // Clear translation cache when language changes
      translationCache.clear();
      
      return true;
    } catch (error) {
      console.error('Error changing language:', error);
      return false;
    }
  };

  // Function to translate text
  const translateText = async (text, targetLang = currentLanguage) => {
    if (!text) return '';
    if (targetLang === 'en') return text; // Don't translate if target is English

    // Check cache first
    const cacheKey = `${text}:${targetLang}`;
    if (translationCache.has(cacheKey)) {
      return translationCache.get(cacheKey);
    }

    try {
      const response = await axios.post(`${API_URL}/api/chat/translate`, {
        text,
        targetLang,
        sourceLang: 'auto' // Let Google Cloud Translation detect the source language
      });

      const translation = response.data.translation;
      
      // Cache the translation
      translationCache.set(cacheKey, translation);
      
      return translation;
    } catch (error) {
      console.error('Translation error:', error);
      return text; // Return original text if translation fails
    }
  };

  // Function to translate a single message
  const translateMessage = async (messageId, targetLang = currentLanguage) => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.post(`${API_URL}/api/chat/translate-message`, {
        messageId,
        targetLanguage: targetLang
      }, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      return response.data.translation;
    } catch (error) {
      console.error('Message translation error:', error);
      throw error;
    }
  };

  // Function to translate multiple messages at once
  const translateMessages = async (messageIds, targetLang = currentLanguage) => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.post(`${API_URL}/api/chat/translate-messages`, {
        messageIds,
        targetLanguage: targetLang
      }, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      return response.data.translations;
    } catch (error) {
      console.error('Bulk message translation error:', error);
      throw error;
    }
  };

  // Function to get UI translations
  const t = (key) => {
    const translations = UI_TRANSLATIONS[currentLanguage] || UI_TRANSLATIONS.en;
    return translations[key] || UI_TRANSLATIONS.en[key] || key;
  };

  const value = {
    currentLanguage,
    changeLanguage,
    translateText,
    translateMessage,
    translateMessages,
    t,
    availableLanguages: AVAILABLE_LANGUAGES
  };

  return (
    <TranslationContext.Provider value={value}>
      {children}
    </TranslationContext.Provider>
  );
};

// Custom hook to use the translation context
export const useTranslation = () => {
  const context = useContext(TranslationContext);
  if (!context) {
    throw new Error('useTranslation must be used within a TranslationProvider');
  }
  return context;
}; 