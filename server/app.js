const express = require('express');
const http = require('http');
const cors = require('cors');
const connectDB = require('./config/db');
const { logConfig, getCorsConfig, PORT } = require('./config/server');
const { initializeSocket } = require('./socket');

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
app.use('/api/auth', require('./routes/auth'));
app.use('/api/chat', require('./routes/chat'));
app.use('/api/translator', require('./routes/translator'));

// Try to require and mount friends routes with error handling
try {
  const friendsRouter = require('./routes/friends');
  app.use('/api/friends', friendsRouter);
  console.log('✓ Friends routes loaded successfully');
} catch (error) {
  console.error('✗ Error loading friends routes:', error.message);
  console.error('Stack:', error.stack);
}

app.use('/api/health', require('./routes/health'));

console.log('Routes registered: /api/auth, /api/chat, /api/translator, /api/friends, /api/health');

// Basic health check
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Compatibility health endpoint used by the client service monitor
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
  .then(() => {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`Server running at http://localhost:${PORT}`);
      console.log(`Health check: http://localhost:${PORT}/api/health`);
    });
  })
  .catch(err => {
    console.error('MongoDB connection failed:', err);
    if (process.env.NODE_ENV === 'development') {
      console.warn('Starting server WITHOUT DB in development mode');
      server.listen(PORT, '0.0.0.0', () => {
        console.log(`Server running at http://localhost:${PORT} (NO DB)`);
        console.log(`Health check: http://localhost:${PORT}/api/health`);
      });
    }
  });

module.exports = app;