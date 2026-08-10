/**
 * Single source of truth for runtime configuration.
 *
 * These values used to be inlined in every file that needed them, and the
 * fallbacks had drifted apart: AuthContext / Login / Register / Dashboard /
 * TranslationContext defaulted to `http://localhost:5001` while Api.jsx and
 * socketManager defaulted to `http://localhost:2000`. The server actually
 * listens on 2000, so without a .env the login POST went to a dead port while
 * the socket connected fine — login "failed" for no visible reason.
 */

export const API_URL = (
  import.meta.env.VITE_API_URL || 'http://localhost:2000'
).replace(/\/+$/, '');

export const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

export const IS_GOOGLE_AUTH_ENABLED = Boolean(GOOGLE_CLIENT_ID);

export const TOKEN_STORAGE_KEY = 'token';
