/**
 * Shared Google Cloud credential resolution.
 *
 * Replaces four near-identical `buildClientOptions()` copies (translator,
 * speechToTextModule, textToSpeechModule, streamingAudioHandler) that had
 * already drifted apart: only one set `projectId`, and one swallowed the JSON
 * parse error entirely, so a malformed key produced three console errors and
 * one silent degrade to Application Default Credentials.
 *
 * Two credential strategies, in priority order:
 *   1. GOOGLE_CLOUD_CREDENTIALS_JSON — raw service-account JSON. Useful on
 *      hosts where writing a key file is inconvenient (Render, Vercel, …).
 *   2. GOOGLE_APPLICATION_CREDENTIALS — path to a JSON key file. Consumed
 *      implicitly by google-auth-library's ADC chain when we return `{}`.
 */

// Memoize the *parsed credentials* only — never the options object itself.
let cachedCredentials;   // undefined = not yet resolved, null = none available
let parseFailed = false;

const resolveCredentials = (tag) => {
  if (cachedCredentials !== undefined) return cachedCredentials;

  const jsonCreds = process.env.GOOGLE_CLOUD_CREDENTIALS_JSON;
  if (jsonCreds) {
    try {
      cachedCredentials = JSON.parse(jsonCreds);
      return cachedCredentials;
    } catch (err) {
      parseFailed = true;
      console.error(`${tag} Failed to parse GOOGLE_CLOUD_CREDENTIALS_JSON:`, err.message);
    }
  }

  // Fall through to Application Default Credentials (GOOGLE_APPLICATION_CREDENTIALS).
  cachedCredentials = null;
  return cachedCredentials;
};

/**
 * Build client options for a @google-cloud/* constructor.
 *
 * Returns a FRESH object every call. This is not a micro-optimisation to skip —
 * the constructors mutate the options they are handed. `new Translate(opts)`
 * writes `apiEndpoint: 'translation.googleapis.com'` into it, so handing the
 * same object to the Text-to-Speech client afterwards makes it dial the
 * Translation endpoint and fail with
 * `12 UNIMPLEMENTED: GRPC target method can't be resolved`. Whichever client is
 * constructed first silently poisons the rest.
 *
 * @param {string} tag - log prefix of the calling module, e.g. '[STT]'
 * @returns {Object} client options, safe to mutate
 */
const getClientOptions = (tag = '[GCP]') => {
  const credentials = resolveCredentials(tag);
  if (!credentials) return {};

  const options = { credentials };
  // projectId matters for the Translate v2 client and is harmless for the others.
  if (credentials.project_id) options.projectId = credentials.project_id;
  return options;
};

/**
 * Whether any Google Cloud credential source is configured.
 *
 * The @google-cloud clients construct lazily, so a server with no credentials
 * still logs "client initialized" and only fails at the first API call. This
 * lets startup say so up front instead.
 */
const isConfigured = () =>
  Boolean(
    (process.env.GOOGLE_CLOUD_CREDENTIALS_JSON && !parseFailed) ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS
  );

const describeCredentialSource = () => {
  if (process.env.GOOGLE_CLOUD_CREDENTIALS_JSON) {
    return parseFailed
      ? 'GOOGLE_CLOUD_CREDENTIALS_JSON (INVALID JSON)'
      : 'GOOGLE_CLOUD_CREDENTIALS_JSON';
  }
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    return 'GOOGLE_APPLICATION_CREDENTIALS';
  }
  return 'Not Configured';
};

module.exports = { getClientOptions, isConfigured, describeCredentialSource };
