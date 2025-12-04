import React, { useState } from 'react';
import { useTranslation } from '../contexts/TranslationContext';

const MessageTranslateButton = ({ 
  message, 
  onTranslationUpdate,
  preferredLanguage,
  size = 'small'
}) => {
  const { translateMessage, t } = useTranslation();
  const [isTranslating, setIsTranslating] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);

  const hasTranslation = message.translations && 
    typeof message.translations === 'object' && 
    message.translations[preferredLanguage];

  const isAlreadyInPreferredLanguage = message.originalLanguage === preferredLanguage;

  const handleTranslate = async () => {
    if (!message._id || isAlreadyInPreferredLanguage) return;

    setIsTranslating(true);
    try {
      const translation = await translateMessage(message._id, preferredLanguage);
      
      // Update the message object
      const updatedMessage = {
        ...message,
        translations: {
          ...message.translations,
          [preferredLanguage]: translation
        }
      };

      if (onTranslationUpdate) {
        onTranslationUpdate(updatedMessage);
      }
    } catch (error) {
      console.error('Error translating message:', error);
    } finally {
      setIsTranslating(false);
    }
  };

  const toggleOriginal = () => {
    setShowOriginal(!showOriginal);
  };

  // Don't show button if message is already in preferred language
  if (isAlreadyInPreferredLanguage) return null;

  const buttonSize = size === 'small' ? '14px' : '16px';
  const iconSize = size === 'small' ? '12px' : '14px';

  return (
    <div className="message-translate-controls" style={{ display: 'flex', gap: '0.25rem', alignItems: 'center' }}>
      {!hasTranslation ? (
        <button
          onClick={handleTranslate}
          disabled={isTranslating}
          className="message-translate-btn"
          title={t('translateMessages')}
          style={{
            padding: size === 'small' ? '0.25rem' : '0.375rem',
            borderRadius: 'var(--radius-sm)',
            background: 'transparent',
            color: 'var(--text-muted)',
            border: '1px solid transparent',
            fontSize: buttonSize,
            cursor: isTranslating ? 'not-allowed' : 'pointer',
            transition: 'all var(--transition-fast)',
            display: 'flex',
            alignItems: 'center',
            opacity: isTranslating ? 0.5 : 0.7
          }}
          onMouseEnter={(e) => {
            if (!isTranslating) {
              e.currentTarget.style.background = 'var(--button-surface)';
              e.currentTarget.style.color = 'var(--text-primary)';
              e.currentTarget.style.opacity = '1';
            }
          }}
          onMouseLeave={(e) => {
            if (!isTranslating) {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.color = 'var(--text-muted)';
              e.currentTarget.style.opacity = '0.7';
            }
          }}
        >
          <svg 
            width={iconSize} 
            height={iconSize} 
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
        </button>
      ) : (
        <button
          onClick={toggleOriginal}
          className="message-original-toggle"
          title={showOriginal ? t('hideOriginal') : t('showOriginal')}
          style={{
            padding: size === 'small' ? '0.25rem' : '0.375rem',
            borderRadius: 'var(--radius-sm)',
            background: showOriginal ? 'var(--surface-contrast)' : 'transparent',
            color: showOriginal ? 'var(--primary-hover)' : 'var(--text-muted)',
            border: '1px solid transparent',
            fontSize: buttonSize,
            cursor: 'pointer',
            transition: 'all var(--transition-fast)',
            display: 'flex',
            alignItems: 'center',
            opacity: 0.7
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'var(--button-surface)';
            e.currentTarget.style.color = 'var(--text-primary)';
            e.currentTarget.style.opacity = '1';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = showOriginal ? 'var(--surface-contrast)' : 'transparent';
            e.currentTarget.style.color = showOriginal ? 'var(--primary-hover)' : 'var(--text-muted)';
            e.currentTarget.style.opacity = '0.7';
          }}
        >
          <svg 
            width={iconSize} 
            height={iconSize} 
            viewBox="0 0 24 24" 
            fill="none" 
            stroke="currentColor" 
            strokeWidth="2"
          >
            {showOriginal ? (
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
            ) : (
              <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
            )}
            <path d="M1 1l22 22" />
          </svg>
        </button>
      )}
    </div>
  );
};

export default MessageTranslateButton;