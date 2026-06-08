const User = require('../models/User');

// ---------------------------------------------------------------------------
// Tuning constants
// ---------------------------------------------------------------------------
// Socket.IO's own ping/pong already proves liveness within seconds. The DB
// `lastActive` field is only used for stale-user reports, so a slow heartbeat
// is fine. 5 min is 10x less DB churn than the old 30 s interval.
const HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Broadcast a presence change to the user's friends only (not every connected
 * socket). Falls back to a global broadcast if the user has no friend list.
 */
const broadcastPresenceToFriends = async (io, userId, payload) => {
  try {
    const user = await User.findById(userId).select('friends').lean();
    const friendIds = (user?.friends || []).map(id => id.toString());

    if (friendIds.length === 0) {
      // No friends to notify — skip the broadcast entirely.
      return;
    }

    // Walk through every connected socket and emit only to friends.
    // io.sockets.sockets is a Map; iterating it is O(connected users).
    for (const [, s] of io.sockets.sockets) {
      const targetUserId = s.user?.userId;
      if (targetUserId && friendIds.includes(targetUserId.toString())) {
        s.emit('userStatusChanged', payload);
      }
    }
  } catch (err) {
    console.error('broadcastPresenceToFriends failed:', err.message);
  }
};

/**
 * Handle user connection and status updates
 * @param {Object} io - Socket.IO instance
 * @param {Object} socket - Socket connection
 * @param {Object} users - Active users object
 */
const handleUserConnection = async (io, socket, users) => {
  if (!socket.user) {
    console.error('Socket connected without user data:', socket.id);
    return;
  }

  // Register in the in-memory active users map first so other handlers see it
  users[socket.id] = {
    userId: socket.user.userId,
    socketId: socket.id
  };

  try {
    // Atomic single-field update (cheaper than findByIdAndUpdate which
    // returns the full doc by default).
    const now = Date.now();
    await User.updateOne(
      { _id: socket.user.userId },
      { $set: { socketId: socket.id, status: 'online', lastActive: now } }
    );

    // Notify only this user's friends, not every connected socket.
    broadcastPresenceToFriends(io, socket.user.userId, {
      userId: socket.user.userId,
      socketId: socket.id,
      status: 'online',
      lastActive: now
    });

    // Slow heartbeat — only updates `lastActive` (Socket.IO proves liveness
    // separately). 5 min interval, atomic updateOne, no doc returned.
    const heartbeatInterval = setInterval(async () => {
      try {
        await User.updateOne(
          { _id: socket.user.userId },
          { $set: { lastActive: Date.now() } }
        );
      } catch (err) {
        console.error('Heartbeat error:', err.message);
      }
    }, HEARTBEAT_INTERVAL_MS);

    socket.on('disconnect', async () => {
      clearInterval(heartbeatInterval);
      try {
        await User.updateOne(
          { _id: socket.user.userId },
          { $set: { socketId: null, status: 'offline', lastActive: Date.now() } }
        );

        broadcastPresenceToFriends(io, socket.user.userId, {
          userId: socket.user.userId,
          socketId: null,
          status: 'offline',
          lastActive: Date.now()
        });
      } catch (err) {
        console.error('Error updating user status on disconnect:', err.message);
      }
    });
  } catch (err) {
    console.error('Error in socket connection:', err);
  }
};

module.exports = handleUserConnection;
