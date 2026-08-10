import React, { useEffect, useRef, useState } from 'react';
import { GOOGLE_CLIENT_ID, IS_GOOGLE_AUTH_ENABLED } from '../config';

const GSI_SRC = 'https://accounts.google.com/gsi/client';

/**
 * Load the Google Identity Services script once, shared across mounts.
 * Resolves when `window.google.accounts.id` is usable.
 */
let gsiPromise = null;
const loadGsi = () => {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.google?.accounts?.id) return Promise.resolve();

  if (!gsiPromise) {
    gsiPromise = new Promise((resolve, reject) => {
      // Always append a fresh <script>. Reusing an existing tag looked like a
      // sensible dedupe, but after a failed load its load/error events have
      // already fired: listeners attached to it never run, so the retry
      // promise never settled and the user got neither a button nor an error
      // message for the rest of the tab's life. Any dead tag is removed first
      // so they can't accumulate.
      document
        .querySelectorAll(`script[src="${GSI_SRC}"]`)
        .forEach(node => node.remove());

      const script = document.createElement('script');

      script.addEventListener(
        'load',
        () => {
          if (window.google?.accounts?.id) resolve();
          else reject(new Error('Google Identity Services loaded without the id API'));
        },
        { once: true }
      );

      script.addEventListener(
        'error',
        () => {
          // Let a later mount retry — a failed load shouldn't be permanent.
          gsiPromise = null;
          script.remove();
          reject(new Error('Could not load Google Sign-In'));
        },
        { once: true }
      );

      script.src = GSI_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    });
  }

  return gsiPromise;
};

/**
 * Renders Google's official "Sign in with Google" button.
 *
 * Google hands back a signed ID token (`credential`); we never see the user's
 * Google password, and the token is verified server-side against our client id.
 *
 * Renders nothing when VITE_GOOGLE_CLIENT_ID is unset — better than showing a
 * button that can only fail.
 */
const GoogleSignInButton = ({ onCredential, text = 'signin_with', disabled = false }) => {
  const containerRef = useRef(null);
  const callbackRef = useRef(onCredential);
  const [scriptError, setScriptError] = useState('');

  // Keep the latest callback without re-initializing GSI on every render.
  useEffect(() => {
    callbackRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    if (!IS_GOOGLE_AUTH_ENABLED) return undefined;

    let cancelled = false;

    loadGsi()
      .then(() => {
        if (cancelled || !containerRef.current) return;

        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: response => {
            if (response?.credential) callbackRef.current?.(response.credential);
          },
          // FedCM is the supported path now that third-party cookies are going
          // away; without it the prompt silently no-ops in newer Chrome.
          use_fedcm_for_prompt: true,
          auto_select: false,
          cancel_on_tap_outside: true
        });

        window.google.accounts.id.renderButton(containerRef.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          shape: 'pill',
          text,
          logo_alignment: 'left',
          width: Math.min(containerRef.current.offsetWidth || 320, 400)
        });
      })
      .catch(err => {
        if (!cancelled) setScriptError(err.message);
      });

    return () => {
      cancelled = true;
    };
  }, [text]);

  if (!IS_GOOGLE_AUTH_ENABLED) return null;

  return (
    <div style={{ marginTop: '1.25rem' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          margin: '0 0 1rem',
          color: 'var(--text-dim)',
          fontSize: '0.75rem',
          letterSpacing: '0.06em',
          textTransform: 'uppercase'
        }}
      >
        <span style={{ flex: 1, height: 1, background: 'var(--border-divider, rgba(148,163,184,0.25))' }} />
        or
        <span style={{ flex: 1, height: 1, background: 'var(--border-divider, rgba(148,163,184,0.25))' }} />
      </div>

      <div
        ref={containerRef}
        style={{
          display: 'flex',
          justifyContent: 'center',
          minHeight: 44,
          opacity: disabled ? 0.6 : 1,
          pointerEvents: disabled ? 'none' : 'auto'
        }}
      />

      {scriptError && (
        <p style={{ marginTop: 8, fontSize: '0.75rem', color: 'var(--text-muted)', textAlign: 'center' }}>
          {scriptError}
        </p>
      )}
    </div>
  );
};

export default GoogleSignInButton;
