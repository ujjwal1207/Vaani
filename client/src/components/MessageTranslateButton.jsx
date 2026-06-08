import React, { useState } from 'react';
import { useTranslation } from '../contexts/TranslationContext';

const MessageTranslateButton = ({ 
  message, 
  onTranslationUpdate,
  preferredLanguage,
  isOwnMessage = false,
  isTranslated = false,
  size = 'small'
}) => {
  const { translateMessage, t } = useTranslation();
  const [isTranslating, setIsTranslating] = useState(false);

  const isAlreadyInPreferredLanguage = message.originalLanguage === preferredLanguage;

  const handleTranslate = async () => {
    if (!message._id || isAlreadyInPreferredLanguage || isTranslated || isOwnMessage) return;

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

  // Only received messages can be translated from this control
  if (isOwnMessage || isAlreadyInPreferredLanguage) return null;

  const buttonSize = size === 'small' ? '14px' : '16px';
  const iconSize = size === 'small' ? '12px' : '14px';

  return (
    <div className="message-translate-controls" style={{ display: 'flex', gap: '0.25rem', alignItems: 'center' }}>
      <button
        onClick={handleTranslate}
        disabled={isTranslating || isTranslated}
        className="message-translate-btn"
        title={isTranslated ? t('translated') : t('translateMessages')}
        style={{
          padding: size === 'small' ? '0.25rem' : '0.375rem',
          borderRadius: 'var(--radius-sm)',
          background: isTranslated ? 'var(--surface-contrast)' : 'transparent',
          color: isTranslated ? 'var(--primary-hover)' : 'var(--text-muted)',
          border: '1px solid transparent',
          fontSize: buttonSize,
          cursor: isTranslating || isTranslated ? 'not-allowed' : 'pointer',
          transition: 'all var(--transition-fast)',
          display: 'flex',
          alignItems: 'center',
          opacity: isTranslating ? 0.5 : 0.7
        }}
        onMouseEnter={(e) => {
          if (!isTranslating && !isTranslated) {
            e.currentTarget.style.background = 'var(--button-surface)';
            e.currentTarget.style.color = 'var(--text-primary)';
            e.currentTarget.style.opacity = '1';
          }
        }}
        onMouseLeave={(e) => {
          if (!isTranslating && !isTranslated) {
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
          ) : isTranslated ? (
            <path d="M20 6L9 17l-5-5" />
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
    </div>
  );
};

export default MessageTranslateButton;