import React, { useState } from 'react';
import { useTranslation } from '../contexts/TranslationContext';

const TranslateButton = ({ 
  messages, 
  onTranslationComplete, 
  currentUserId,
  preferredLanguage,
  className = ""
}) => {
  const { translateMessages, t } = useTranslation();
  const [isTranslating, setIsTranslating] = useState(false);
  const [translationProgress, setTranslationProgress] = useState(0);

  const isIncomingMessage = (msg) => {
    const senderId = msg?.sender?._id || msg?.sender;
    return Boolean(senderId && currentUserId && senderId !== currentUserId);
  };

  const handleTranslateAll = async () => {
    if (!messages || messages.length === 0) return;

    setIsTranslating(true);
    setTranslationProgress(0);

    try {
      // Filter messages that need translation (exclude already translated messages)
      const messagesToTranslate = messages.filter(msg => {
        if (!isIncomingMessage(msg)) return false;

        const hasTranslation = msg.translations && 
          typeof msg.translations === 'object' && 
          msg.translations[preferredLanguage];
        
        const isAlreadyInPreferredLanguage = msg.originalLanguage === preferredLanguage;
        
        return !hasTranslation && !isAlreadyInPreferredLanguage && msg.content;
      });

      if (messagesToTranslate.length === 0) {
        // All messages are already translated or in preferred language
        setIsTranslating(false);
        return;
      }

      const messageIds = messagesToTranslate.map(msg => msg._id);
      
      // Batch translate messages (process in chunks to avoid overwhelming the server)
      const chunkSize = 10;
      const chunks = [];
      for (let i = 0; i < messageIds.length; i += chunkSize) {
        chunks.push(messageIds.slice(i, i + chunkSize));
      }

      const allTranslations = [];
      
      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        try {
          const translations = await translateMessages(chunk, preferredLanguage);
          allTranslations.push(...translations);
          
          // Update progress
          const progress = ((i + 1) / chunks.length) * 100;
          setTranslationProgress(progress);
        } catch (error) {
          console.error(`Error translating chunk ${i}:`, error);
        }
      }

      // Update messages with translations
      if (onTranslationComplete) {
        onTranslationComplete(allTranslations);
      }

    } catch (error) {
      console.error('Error translating messages:', error);
    } finally {
      setIsTranslating(false);
      setTranslationProgress(0);
    }
  };

  const untranslatedCount = messages ? messages.filter(msg => {
    if (!isIncomingMessage(msg)) return false;

    const hasTranslation = msg.translations && 
      typeof msg.translations === 'object' && 
      msg.translations[preferredLanguage];
    
    const isAlreadyInPreferredLanguage = msg.originalLanguage === preferredLanguage;
    
    return !hasTranslation && !isAlreadyInPreferredLanguage && msg.content;
  }).length : 0;

  if (untranslatedCount === 0) return null;

  return (
    <button
      onClick={handleTranslateAll}
      disabled={isTranslating}
      className={`translate-button ${className}`}
      style={{
        position: 'relative',
        padding: '0.5rem 1rem',
        borderRadius: 'var(--radius-lg)',
        background: isTranslating ? 'var(--button-surface)' : 'var(--primary-color)',
        color: isTranslating ? 'var(--text-muted)' : '#ffffff',
        border: '1px solid var(--border-strong)',
        fontSize: '0.875rem',
        fontWeight: '500',
        cursor: isTranslating ? 'not-allowed' : 'pointer',
        transition: 'all var(--transition-base)',
        display: 'flex',
        alignItems: 'center',
        gap: '0.5rem',
        opacity: isTranslating ? 0.7 : 1
      }}
      onMouseEnter={(e) => {
        if (!isTranslating) {
          e.currentTarget.style.background = 'var(--primary-hover)';
          e.currentTarget.style.transform = 'translateY(-1px)';
        }
      }}
      onMouseLeave={(e) => {
        if (!isTranslating) {
          e.currentTarget.style.background = 'var(--primary-color)';
          e.currentTarget.style.transform = 'translateY(0)';
        }
      }}
    >
      {/* Translation Icon */}
      <svg 
        width="16" 
        height="16" 
        viewBox="0 0 24 24" 
        fill="none" 
        stroke="currentColor" 
        strokeWidth="2"
        className={isTranslating ? 'animate-spin' : ''}
      >
        {isTranslating ? (
          <path d="M21 12a9 9 0 11-6.219-8.56" />
        ) : (
          <>
            <path d="M5 8l6 6" />
            <path d="M4 14l6-6 2-3" />
            <path d="M2 5h12" />
            <path d="M7 2h1" />
            <path d="M22 22l-5-10-5 10" />
            <path d="M14 18h6" />
          </>
        )}
      </svg>

      {/* Button Text */}
      <span>
        {isTranslating 
          ? `${t('translating')} (${Math.round(translationProgress)}%)`
          : `${t('translateAll')} (${untranslatedCount})`
        }
      </span>

      {/* Progress Bar */}
      {isTranslating && (
        <div 
          style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            height: '2px',
            background: 'var(--primary-hover)',
            borderRadius: '0 0 var(--radius-lg) var(--radius-lg)',
            transition: 'width 0.3s ease',
            width: `${translationProgress}%`
          }}
        />
      )}
    </button>
  );
};

export default TranslateButton;