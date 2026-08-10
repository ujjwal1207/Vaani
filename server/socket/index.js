const socketIo = require('socket.io');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

// Import handler modules
const handleUserConnection = require('./userHandler');
const { broadcastPresenceToFriends } = require('./userHandler');
const handleRooms = require('./roomHandler');
const { handleMessaging } = require('./messageHandler');
const handleWebRTC = require('./webrtcHandler');
const handleStreamingAudio = require('./streamingAudioHandler');
const handleDisconnect = require('./disconnectHandler');
const User = require('../models/User');
const presence = require('../utils/presence');

// Store active users and their rooms
const users = {};
const rooms = {};

// How often to reconcile DB presence against live sockets.
const PRESENCE_SWEEP_MS = 60 * 1000;

/**
 * Clear every presence flag left behind by a previous process.
 *
 * A crash, redeploy or plain Ctrl-C never runs the disconnect handlers, so the
 * whole user base stays `status: 'online'` with a socket id that died with the
 * old process. That is the single biggest source of "shows online when
 * offline" — it survives restarts and never self-heals.
 */
const resetStalePresence = async () => {
  if (mongoose.connection.readyState !== 1) {
    console.warn('Skipping presence reset — no DB connection');
    return;
  }

  try {
    const result = await User.updateMany(
      { $or: [{ status: 'online' }, { socketId: { $nin: [null, ''] } }] },
      { $set: { status: 'offline', socketId: null } }
    );
    console.log(`✓ Presence reset on boot: ${result.modifiedCount} user(s) cleared`);
  } catch (err) {
    console.error('Presence reset failed:', err.message);
  }
};

/**
 * Initialize Socket.IO with the HTTP server
 * @param {Object} server - HTTP server instance
 * @param {Array} allowedOrigins - CORS allowed origins
 * @returns {Object} - Configured Socket.IO instance
 */
const initializeSocket = (server, allowedOrigins) => {
  console.log('Initializing Socket.IO with allowed origins:', allowedOrigins);
  
  const io = socketIo(server, { 
    path: '/socket.io',
    cors: {
      origin: (origin, callback) => {
        // Allow requests with no origin (mobile apps, curl, native clients).
        if (!origin || allowedOrigins.indexOf(origin) !== -1) {
          return callback(null, true);
        }
        // Mirror the Express CORS policy: permissive in development so local
        // tooling (LAN IPs, alternate ports) works without env tweaks; strict
        // in production where ALLOWED_ORIGINS must be configured.
        if (process.env.NODE_ENV !== 'production') {
          console.warn(`Socket.IO CORS: allowing dev origin ${origin}`);
          return callback(null, true);
        }
        console.warn(`Origin ${origin} not allowed by Socket.IO CORS policy`);
        return callback(new Error('Origin not allowed by CORS'), false);
      },
      methods: ['GET', 'POST', 'PUT', 'DELETE'],
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'x-auth-token']
    },
    // Connection settings tuned for hosts that proxy WebSocket upgrades slowly
    transports: ['websocket', 'polling'],
    allowUpgrades: true,
    upgradeTimeout: 20000,
    pingTimeout: parseInt(process.env.SOCKET_PING_TIMEOUT || 30000),
    pingInterval: parseInt(process.env.SOCKET_PING_INTERVAL || 25000),
    maxHttpBufferSize: 5e6, // 5MB
    perMessageDeflate: {
      threshold: 32768 // Only compress messages larger than this
    },
    connectTimeout: 30000,
    // Disable serving client code (client should bring its own)
    serveClient: false
  });

  // Socket.IO middleware for authentication
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.split(' ')[1];
    
    if (!token) {
      console.error('No token provided for socket connection');
      return next(new Error('Authentication error: No token provided'));
    }
    
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.user = decoded;
      console.log('Socket authenticated for user:', decoded.userId);
      next();
    } catch (err) {
      console.error('Socket authentication error:', err.message);
      return next(new Error('Authentication error: Invalid token'));
    }
  });

  // Handle socket connections
  io.on('connection', async (socket) => {
    console.log('New client connected:', socket.id);
    
    // Log transport used for debugging
    console.log(`Client transport: ${socket.conn.transport.name}`);

    // Add error handling for socket events
    socket.on('error', (error) => {
      console.error('Socket error:', error);
    });
    
    // Handle user connection and status
    handleUserConnection(io, socket, users);
    
    // Handle room operations
    handleRooms(io, socket, rooms);
    
    // Handle messaging
    handleMessaging(io, socket, users);
    
    // Handle WebRTC signaling
    handleWebRTC(io, socket);
    
    // Handle streaming audio translation (STT -> translate -> TTS).
    // The old batch pipeline (audioHandler.js + speechTranslator.js) was
    // removed: the client hardcodes USE_STREAMING_STT = true, so none of its
    // events ('translateAudio', 'translateRemoteAudio', 'pingAudioSystem')
    // could ever be emitted.
    handleStreamingAudio(io, socket, users);

    // Handle disconnect
    handleDisconnect(io, socket, users, rooms);
  });

  // ---------------------------------------------------------------------
  // Presence sweeper
  //
  // NOTE: this assumes a single app instance owns presence (the current
  // deployment shape). Behind a multi-instance load balancer, swap the
  // in-process registry for a shared store (e.g. the Redis Socket.IO adapter)
  // before enabling the sweep — otherwise each instance would mark the other
  // instances' users offline.
  //
  // Reconciles three sources that can drift apart: the in-memory `users` map
  // (keyed by socket id), the presence registry, and the `status`/`socketId`
  // columns in Mongo. The previous version only pruned the in-memory map and
  // left the DB — the thing every client actually reads — untouched.
  // ---------------------------------------------------------------------
  const sweepInterval = setInterval(async () => {
    // 1. Drop in-memory entries whose socket is gone.
    for (const socketId of Object.keys(users)) {
      if (!io.sockets.sockets.get(socketId)) {
        const { userId } = users[socketId] || {};
        delete users[socketId];
        if (userId) presence.unregisterSocket(userId, socketId);
      }
    }

    // 2. Drop registry entries whose socket is gone.
    for (const userId of presence.getOnlineUserIds()) {
      for (const socketId of presence.getSocketIds(userId)) {
        if (!io.sockets.sockets.get(socketId)) {
          presence.unregisterSocket(userId, socketId);
        }
      }
    }

    // 3. Repair the DB: anyone flagged online without a live socket in this
    //    process is a ghost.
    if (mongoose.connection.readyState !== 1) return;

    try {
      const onlineIds = presence.getOnlineUserIds();

      // Collect the ids first — updateMany won't tell us *which* rows it
      // touched, and we need them to notify each ghost's friends. Without the
      // broadcast the DB is correct but every friend's contact list keeps a
      // stale green dot until the next 30s poll, which is the exact symptom
      // this sweep exists to eliminate.
      const ghosts = await User.find(
        { status: 'online', _id: { $nin: onlineIds } },
        { _id: 1 }
      ).lean();

      if (ghosts.length === 0) return;

      const ghostIds = ghosts.map(g => g._id);
      await User.updateMany(
        { _id: { $in: ghostIds } },
        { $set: { status: 'offline', socketId: null } }
      );

      console.log(`Presence sweep: cleared ${ghostIds.length} ghost online user(s)`);

      const lastActive = Date.now();
      for (const id of ghostIds) {
        broadcastPresenceToFriends(io, id.toString(), {
          userId: id.toString(),
          socketId: null,
          status: 'offline',
          lastActive
        });
      }
    } catch (err) {
      console.error('Presence sweep failed:', err.message);
    }
  }, PRESENCE_SWEEP_MS);

  // Don't hold the event loop open just for the sweeper.
  if (typeof sweepInterval.unref === 'function') sweepInterval.unref();

  return io;
};

/**
 * Mark everyone offline on a clean shutdown so a redeploy doesn't leave the
 * whole user base showing as online until the next boot.
 */
const shutdownPresence = async () => {
  const onlineIds = presence.getOnlineUserIds();
  presence.clear();

  if (onlineIds.length === 0 || mongoose.connection.readyState !== 1) return;

  try {
    await User.updateMany(
      { _id: { $in: onlineIds } },
      { $set: { status: 'offline', socketId: null } }
    );
    console.log(`Marked ${onlineIds.length} user(s) offline on shutdown`);
  } catch (err) {
    console.error('Shutdown presence cleanup failed:', err.message);
  }
};

module.exports = { initializeSocket, resetStalePresence, shutdownPresence };