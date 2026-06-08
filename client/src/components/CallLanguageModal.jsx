import React, { useEffect, useMemo, useState } from "react";
import {
  VOICE_LANGUAGE_OPTIONS,
  isVoiceSupported,
} from "../constants/supportedLanguages";

const CallLanguageModal = ({
  isOpen,
  callType,
  contactName,
  defaultLanguage,
  onCancel,
  onConfirm,
}) => {
  const fallback = useMemo(
    () => (isVoiceSupported(defaultLanguage) ? defaultLanguage : "en"),
    [defaultLanguage]
  );

  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(fallback);

  useEffect(() => {
    if (isOpen) {
      setSelected(fallback);
      setSearch("");
    }
  }, [isOpen, fallback]);

  if (!isOpen) return null;

  const filtered = VOICE_LANGUAGE_OPTIONS.filter((opt) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      opt.label.toLowerCase().includes(q) ||
      opt.nativeName.toLowerCase().includes(q) ||
      opt.value.toLowerCase().includes(q)
    );
  });

  const callTypeLabel = callType === "video" ? "video call" : "audio call";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4"
      style={{
        background: "rgba(0, 0, 0, 0.6)",
        backdropFilter: "blur(8px)",
        animation: "fadeIn 0.18s ease-out",
      }}
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md rounded-2xl overflow-hidden flex flex-col"
        style={{
          background: "var(--surface-card)",
          border: "1px solid var(--panel-border)",
          backdropFilter: "blur(var(--panel-blur))",
          color: "var(--text-primary)",
          maxHeight: "82vh",
          animation: "scaleIn 0.22s cubic-bezier(0.175, 0.885, 0.32, 1.275)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-4 flex items-start justify-between"
          style={{ borderBottom: "1px solid var(--border-divider)" }}
        >
          <div>
            <div
              className="text-xs font-medium uppercase tracking-wider"
              style={{ color: "var(--text-muted)", letterSpacing: "0.08em" }}
            >
              Start {callTypeLabel}
            </div>
            <h3
              className="text-lg font-semibold mt-1"
              style={{ letterSpacing: "-0.01em" }}
            >
              Choose your call language
            </h3>
            <p
              className="text-xs mt-1.5"
              style={{ color: "var(--text-muted)", lineHeight: 1.5 }}
            >
              {contactName
                ? `You'll hear ${contactName} in this language during the call.`
                : "You'll hear the other speaker translated into this language."}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel"
            className="rounded-lg p-1.5 transition-colors"
            style={{
              color: "var(--text-muted)",
              background: "transparent",
              border: "1px solid transparent",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = "var(--button-surface)";
              e.currentTarget.style.color = "var(--text-primary)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = "transparent";
              e.currentTarget.style.color = "var(--text-muted)";
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div
          className="px-5 pt-4 pb-3"
          style={{ borderBottom: "1px solid var(--border-divider)" }}
        >
          <div className="relative">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search languages…"
              className="w-full pl-9 pr-3 py-2.5 rounded-xl outline-none text-sm"
              style={{
                background: "var(--input-bg)",
                border: "1px solid var(--input-border)",
                color: "var(--text-primary)",
              }}
              onFocus={(e) => (e.target.style.borderColor = "var(--input-border-focus)")}
              onBlur={(e) => (e.target.style.borderColor = "var(--input-border)")}
            />
            <svg
              className="absolute left-2.5 top-3"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ color: "var(--text-muted)" }}
            >
              <circle cx="11" cy="11" r="7" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </div>
        </div>

        <div className="overflow-y-auto px-2 py-2 flex-1">
          {filtered.length === 0 ? (
            <p
              className="text-center py-8 text-sm"
              style={{ color: "var(--text-muted)" }}
            >
              No matching languages.
            </p>
          ) : (
            <ul className="space-y-0.5">
              {filtered.map((opt) => {
                const active = selected === opt.value;
                return (
                  <li key={opt.value}>
                    <button
                      type="button"
                      onClick={() => setSelected(opt.value)}
                      className="w-full flex items-center justify-between rounded-lg px-3 py-2.5 text-left transition-colors"
                      style={{
                        background: active
                          ? "var(--contact-active-bg)"
                          : "transparent",
                        border: `1px solid ${
                          active ? "var(--border-strong)" : "transparent"
                        }`,
                        color: "var(--text-primary)",
                      }}
                      onMouseEnter={(e) => {
                        if (!active)
                          e.currentTarget.style.background =
                            "var(--contact-hover-bg)";
                      }}
                      onMouseLeave={(e) => {
                        if (!active)
                          e.currentTarget.style.background = "transparent";
                      }}
                    >
                      <span className="flex flex-col">
                        <span className="text-sm font-medium">{opt.label}</span>
                        <span
                          className="text-xs"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {opt.nativeName}
                        </span>
                      </span>
                      {active && (
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ color: "var(--primary-hover)" }}>
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div
          className="px-5 py-4 flex items-center justify-between gap-3"
          style={{
            borderTop: "1px solid var(--border-divider)",
            background: "var(--surface-muted)",
          }}
        >
          <p
            className="text-xs"
            style={{ color: "var(--text-dim)", lineHeight: 1.4 }}
          >
            Voice translation only supports STT+TTS languages.
          </p>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={onCancel}
              className="px-3.5 py-2 rounded-lg text-sm font-medium transition-colors"
              style={{
                background: "var(--button-surface)",
                color: "var(--text-primary)",
                border: "1px solid var(--button-border)",
              }}
              onMouseEnter={(e) =>
                (e.currentTarget.style.background =
                  "var(--button-surface-hover)")
              }
              onMouseLeave={(e) =>
                (e.currentTarget.style.background = "var(--button-surface)")
              }
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onConfirm(selected)}
              className="px-4 py-2 rounded-lg text-sm font-semibold transition-all inline-flex items-center gap-2"
              style={{
                background:
                  "linear-gradient(135deg, #4F46E5 0%, #6366F1 100%)",
                color: "white",
                border: "1px solid rgba(129, 140, 248, 0.5)",
              }}
              onMouseEnter={(e) =>
                (e.currentTarget.style.transform = "translateY(-1px)")
              }
              onMouseLeave={(e) =>
                (e.currentTarget.style.transform = "translateY(0)")
              }
            >
              {callType === "video" ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="23 7 16 12 23 17 23 7" />
                  <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                </svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.13.96.37 1.9.72 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.91.35 1.85.59 2.81.72A2 2 0 0122 16.92z" />
                </svg>
              )}
              Start call
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CallLanguageModal;
