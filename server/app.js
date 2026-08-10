const express = require('express');
const http = require('http');
const cors = require('cors');
const connectDB = require('./config/db');
const ensureIndexes = require('./config/ensureIndexes');
const { logConfig, getCorsConfig, PORT } = require('./config/server');
const { initializeSocket, resetStalePresence, shutdownPresence } = require('./socket');

// Log environment info
logConfig();

// Setup Express and HTTP server
const app = express();
const server = http.createServer(app);

// Get CORS configuration
const { allowedOrigins, corsOptions } = getCorsConfig();

// Initialize Socket.IO
const io = initializeSocket(server, allowedOrigins);

// Apply middleware
app.use(cors(corsOptions));
app.use(express.json());

// Add request logging middleware
app.use((req, res, next) => {
  console.log(`${req.method} ${req.path}`);
  next();
});

// Define routes
// NOTE: /api/translator is gone — it was the last Azure Cognitive Services
// integration. Text translation now runs through POST /api/chat/translate,
// backed by Google Cloud Translation (utils/translator.js).
app.use('/api/auth', require('./routes/auth'));
app.use('/api/chat', require('./routes/chat'));

app.use('/api/friends', require('./routes/friends'));

console.log('Routes registered: /api/auth, /api/chat, /api/friends');

// Health probe. Polled by the client's service monitor (services/Api.jsx).
// The former /api/health/* router and the duplicate GET /health were removed —
// nothing queried them, and no deploy config referenced them as a healthcheck.
app.get('/status', (req, res) => {
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Welcome route
app.get('/', (req, res) => {
  res.send("Welcome to Vani backend API");
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({
    error: {
      message: 'Internal Server Error',
      detail: process.env.NODE_ENV === 'development' ? err.message : undefined
    }
  });
});

// Connect DB and start server
connectDB()
  .then(async () => {
    // Reconcile indexes before the first write — the pre-OAuth schema left a
    // non-sparse unique index on mobileNumber that blocks passwordless signups.
    await ensureIndexes();

    // A crashed or force-killed process never runs the socket disconnect
    // handlers, so every user in the DB is still flagged online with a dead
    // socket id. Clear that before anyone can read it.
    await resetStalePresence();

    server.listen(PORT, '0.0.0.0', () => {
      console.log(`Server running at http://localhost:${PORT}`);
      console.log(`Health check: http://localhost:${PORT}/status`);
    });
  })
  .catch(err => {
    console.error('MongoDB connection failed:', err);
    if (process.env.NODE_ENV === 'development') {
      console.warn('Starting server WITHOUT DB in development mode');
      server.listen(PORT, '0.0.0.0', () => {
        console.log(`Server running at http://localhost:${PORT} (NO DB)`);
        console.log(`Health check: http://localhost:${PORT}/status`);
      });
    }
  });

// ---- Graceful shutdown ----
// Without this, a redeploy or Ctrl-C leaves the whole user base showing as
// online until the next boot's presence reset.
let shuttingDown = false;
const gracefulShutdown = signal => async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${signal} received — shutting down`);

  const forceExit = setTimeout(() => {
    console.warn('Shutdown timed out, forcing exit');
    process.exit(1);
  }, 10000);
  forceExit.unref();

  try {
    await shutdownPresence();
    io.close();
    await new Promise(resolve => server.close(resolve));
  } catch (err) {
    console.error('Error during shutdown:', err.message);
  } finally {
    clearTimeout(forceExit);
    process.exit(0);
  }
};

process.on('SIGINT', gracefulShutdown('SIGINT'));
process.on('SIGTERM', gracefulShutdown('SIGTERM'));

module.exports = app;