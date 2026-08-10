const dotenv = require('dotenv');

// Load environment variables
dotenv.config();

// Required after dotenv.config() so it sees the loaded vars.
const { isConfigured: isGoogleCloudConfigured, describeCredentialSource } = require('./googleCloud');

// Log important configurations on startup
const logConfig = () => {
  console.log('Environment Configuration:');
  console.log('NODE_ENV:', process.env.NODE_ENV || 'development');
  console.log('PORT:', process.env.PORT || 2000);
  console.log('MongoDB:', process.env.MONGO_URI ? 'Configured' : 'Not Configured');
  // Speech-to-Text, Text-to-Speech and Translation all run on Google Cloud.
  // This used to report Azure Translator/Speech status, which had been dead
  // since the migration and sent operators hunting for the wrong keys.
  console.log('Google Cloud AI:', describeCredentialSource());
  console.log('Google Sign-In:', process.env.GOOGLE_CLIENT_ID ? 'Configured' : 'Not Configured');

  if (!process.env.JWT_SECRET) {
    console.error('✗ JWT_SECRET is not set — every login and socket handshake will fail.');
  }

  // The @google-cloud clients construct lazily, so without credentials the
  // server boots looking healthy and only fails at the first translate / STT /
  // TTS call. Say it at startup instead.
  if (!isGoogleCloudConfigured()) {
    console.error(
      '✗ No Google Cloud credentials — translation, speech-to-text and text-to-speech ' +
      'will fail at first use. Set GOOGLE_CLOUD_CREDENTIALS_JSON or GOOGLE_APPLICATION_CREDENTIALS.'
    );
  }
};

// CORS configuration
const getCorsConfig = () => {
  // Local dev origins only. Deployed frontends belong in ALLOWED_ORIGINS so
  // they can change without a code edit — the old hardcoded Vercel/Azure hosts
  // were dead and only served to make the real origin list hard to read.
  const baseAllowedOrigins = [
    'http://localhost:5173',
    'http://localhost:5174',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5174'
  ];
  
  // Process environment variable with additional origins if defined
  let additionalOrigins = [];
  if (process.env.ALLOWED_ORIGINS) {
    try {
      additionalOrigins = process.env.ALLOWED_ORIGINS.split(',').map(origin => origin.trim());
      console.log('Additional origins:', additionalOrigins);
    } catch (error) {
      console.error('Error parsing ALLOWED_ORIGINS:', error);
    }
  }
  
  // Combine all origins
  const allowedOrigins = [...baseAllowedOrigins, ...additionalOrigins];
  console.log('Allowed origins:', allowedOrigins);

  // There is no hardcoded production fallback any more, so a deploy with an
  // unset ALLOWED_ORIGINS would reject every browser request. Say so loudly.
  if (process.env.NODE_ENV === 'production' && additionalOrigins.length === 0) {
    console.error(
      '✗ NODE_ENV=production but ALLOWED_ORIGINS is empty — every cross-origin ' +
      'request will be blocked. Set it to your frontend origin(s), comma-separated.'
    );
  }

  const corsOptions = {
    origin: (origin, callback) => {
      if (process.env.NODE_ENV === 'production') {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          console.warn(`CORS blocked request from origin: ${origin}`);
          callback(new Error('Not allowed by CORS'));
        }
      } else {
        // In development, we're more permissive
        callback(null, true);
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-auth-token', 'x-client-timestamp']
  };

  return { allowedOrigins, corsOptions };
};

module.exports = {
  logConfig,
  getCorsConfig,
  PORT: process.env.PORT || 2000
};