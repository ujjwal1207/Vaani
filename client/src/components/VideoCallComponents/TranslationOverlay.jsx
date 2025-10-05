import React, { useEffect, useRef, useState } from "react";

/**
 * Component to display real-time translations during video calls
 */
const TranslationOverlay = ({
  transcribedText,
  translatedText,
  remoteUser,
  currentLanguage,
}) => {
  const [entries, setEntries] = useState([]);
  const feedRef = useRef(null);
  const previousRef = useRef({ transcribed: "", translated: "" });

  useEffect(() => {
    const baseTranscribed = (transcribedText || "").trim();
    const baseTranslated = (translatedText || "").trim();

    if (!baseTranscribed && !baseTranslated) {
      return;
    }

    const prev = previousRef.current;
    if (
      prev.transcribed === baseTranscribed &&
      prev.translated === baseTranslated
    ) {
      return;
    }

    previousRef.current = {
      transcribed: baseTranscribed,
      translated: baseTranslated,
    };

    setEntries((prevEntries) => {
      const next = [
        ...prevEntries,
        {
          id: Date.now(),
          transcribed: baseTranscribed,
          translated: baseTranslated,
        },
      ];
      return next.slice(-10);
    });
  }, [transcribedText, translatedText]);

  useEffect(() => {
    if (!feedRef.current) return;
    feedRef.current.scrollTo({
      top: feedRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [entries]);

  if (!entries.length) {
    return null;
  }

  const remoteLanguage =
    remoteUser?.preferredLanguage || remoteUser?.language || "original";
  const targetLanguage = currentLanguage || "en";

  return (
    <div className="translation-overlay">
      <div className="translation-feed" ref={feedRef}>
        {entries.map((entry) => {
          const showTranslated =
            entry.translated && entry.translated !== entry.transcribed;
          return (
            <div key={entry.id} className="translation-card">
              <div className="translation-header">
                <span className="translation-speaker">
                  {remoteUser?.name || "Speaker"}
                </span>
                <span className="translation-badge">{`${remoteLanguage.toUpperCase()} → ${targetLanguage.toUpperCase()}`}</span>
              </div>
              {entry.transcribed && (
                <p className="translation-original">{entry.transcribed}</p>
              )}
              {showTranslated && (
                <p className="translation-text">{entry.translated}</p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default TranslationOverlay;
