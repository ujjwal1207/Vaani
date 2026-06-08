import React from "react";

const Feature = ({ icon, title, desc }) => (
  <div className="auth-hero-feature">
    <span className="auth-hero-feature-icon">{icon}</span>
    <span className="auth-hero-feature-text">
      <span className="auth-hero-feature-title">{title}</span>
      <span className="auth-hero-feature-desc">{desc}</span>
    </span>
  </div>
);

const AuthHero = () => {
  return (
    <aside className="auth-hero">
      <div className="auth-hero-content">
        <div className="auth-hero-logo">
          <span className="auth-hero-logo-mark">V</span>
          Vaani
        </div>

        <h2 className="auth-hero-headline">
          Talk to anyone. <br />
          <span>In any language.</span>
        </h2>
        <p className="auth-hero-sub">
          Real-time speech and message translation across 10+ languages.
          Built for conversations that shouldn't be limited by language.
        </p>

        <div className="auth-hero-features">
          <Feature
            icon={
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 8l6 6" />
                <path d="M4 14l6-6 2-3" />
                <path d="M2 5h12" />
                <path d="M7 2h1" />
                <path d="M22 22l-5-10-5 10" />
                <path d="M14 18h6" />
              </svg>
            }
            title="Live translation"
            desc="Speech-to-speech in seconds, with on-screen captions during calls."
          />
          <Feature
            icon={
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M23 7l-7 5 7 5V7z" />
                <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
              </svg>
            }
            title="HD audio & video"
            desc="Crisp, low-latency calls with adaptive bandwidth control."
          />
          <Feature
            icon={
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0110 0v4" />
              </svg>
            }
            title="Private by design"
            desc="Encrypted channels for messages and calls — your conversations stay yours."
          />
        </div>
      </div>

      <div className="auth-hero-foot">© {new Date().getFullYear()} Vaani · Connect across languages</div>
    </aside>
  );
};

export default AuthHero;
