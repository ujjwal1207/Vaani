const { OAuth2Client } = require('google-auth-library');

/**
 * Google Sign-In verification.
 *
 * The client uses Google Identity Services, which hands the browser a signed
 * ID token (JWT). We never trust that token's contents directly — the library
 * checks the signature against Google's rotating public keys, the issuer, the
 * expiry, and that the `aud` claim matches *our* client id. Skipping the
 * audience check would let anyone replay a token minted for a different app.
 */

// Accept several client ids (e.g. separate web + Android ids) as a CSV.
const getAllowedAudiences = () =>
  (process.env.GOOGLE_CLIENT_ID || '')
    .split(',')
    .map(id => id.trim())
    .filter(Boolean);

const isGoogleAuthConfigured = () => getAllowedAudiences().length > 0;

let client = null;
const getClient = () => {
  if (!client) {
    client = new OAuth2Client(getAllowedAudiences()[0]);
  }
  return client;
};

/**
 * @param {string} idToken - the `credential` from Google Identity Services
 * @returns {Promise<{googleId: string, email: string, emailVerified: boolean, name: string, picture: string}>}
 * @throws if the token is malformed, expired, or not issued for this app
 */
const verifyGoogleIdToken = async idToken => {
  const audience = getAllowedAudiences();
  if (audience.length === 0) {
    throw new Error('GOOGLE_CLIENT_ID is not configured');
  }

  const ticket = await getClient().verifyIdToken({ idToken, audience });
  const payload = ticket.getPayload();

  if (!payload) {
    throw new Error('Google ID token has no payload');
  }

  // verifyIdToken already enforces iss, but be explicit — it's cheap.
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(payload.iss)) {
    throw new Error(`Unexpected token issuer: ${payload.iss}`);
  }

  return {
    googleId: payload.sub,
    email: payload.email,
    emailVerified: payload.email_verified === true,
    name: payload.name || payload.given_name,
    picture: payload.picture
  };
};

module.exports = { verifyGoogleIdToken, isGoogleAuthConfigured };
