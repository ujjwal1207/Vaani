const User = require('../models/User');
const presence = require('../utils/presence');

// ---------------------------------------------------------------------------
// Tuning constants
// ---------------------------------------------------------------------------
// Socket.IO's ping/pong proves liveness within seconds; `lastActive` only backs
// the HTTP read path. It must refresh well inside presence.PRESENCE_STALE_MS
// (3 min) or connected users flap to "offline" just before each beat — which
// is exactly what the old 5-min heartbeat against a 5-min window did.
const HEARTBEAT_INTERVAL_MS = 60 * 1000;

/**
 * Broadcast a presence change to the user's friends only (not every connected
 * socket).
 */
const broadcastPresenceToFriends = async (io, userId, payload) => {
  try {
    const user = await User.findById(userId).select('friends').lean();
    const friendIds = new Set((user?.friends || []).map(id => id.toString()));

    if (friendIds.size === 0) return;

    // io.sockets.sockets is a Map; iterating it is O(connected sockets).
    for (const [, s] of io.sockets.sockets) {
      const targetUserId = s.user?.userId;
      if (targetUserId && friendIds.has(targetUserId.toString())) {
        s.emit('userStatusChanged', payload);
      }
    }
  } catch (err) {
    console.error('broadcastPresenceToFriends failed:', err.message);
  }
};

/**
 * Send the freshly-connected socket the current online state of its friends.
 *
 * Without this the client only learns about friends who *change* state after
 * it connects; everyone already online looked offline until the next 30s REST
 * poll landed.
 */
const sendPresenceSnapshot = async socket => {
  try {
    const me = await User.findById(socket.user.userId).select('friends').lean();
    const friendIds = (me?.friends || []).map(id => id.toString());
    if (friendIds.length === 0) {
      socket.emit('presenceSnapshot', []);
      return;
    }

    const snapshot = friendIds
      .filter(id => presence.isOnline(id))
      .map(id => ({
        userId: id,
        socketId: presence.getPrimarySocketId(id),
        status: 'online',
        lastActive: Date.now()
      }));

    socket.emit('presenceSnapshot', snapshot);
  } catch (err) {
    console.error('sendPresenceSnapshot failed:', err.message);
  }
};

/**
 * Handle user connection and status updates
 * @param {Object} io - Socket.IO instance
 * @param {Object} socket - Socket connection
 * @param {Object} users - Active users map, keyed by socket id
 */
const handleUserConnection = async (io, socket, users) => {
  if (!socket.user) {
    console.error('Socket connected without user data:', socket.id);
    return;
  }

  const userId = socket.user.userId.toString();

  // Register in the in-memory maps first so other handlers see it immediately.
  users[socket.id] = { userId, socketId: socket.id };
  const becameOnline = presence.registerSocket(userId, socket.id);

  // Slow heartbeat — only refreshes `lastActive`.
  const heartbeatInterval = setInterval(async () => {
    try {
      await User.updateOne({ _id: userId }, { $set: { lastActive: Date.now() } });
    } catch (err) {
      console.error('Heartbeat error:', err.message);
    }
  }, HEARTBEAT_INTERVAL_MS);

  // ---------------------------------------------------------------------
  // Register the disconnect handler SYNCHRONOUSLY, before any await.
  //
  // It used to be attached after two awaited DB round-trips. A client that
  // dropped during those awaits (reload on a slow connection, or the
  // updateOne throwing) had already fired 'disconnect' by the time the
  // listener existed — so it never ran: the heartbeat interval leaked for the
  // life of the process, and the user stayed in the presence registry, which
  // isUserDocOnline short-circuits on. That is a user stuck "online" while
  // demonstrably offline.
  // ---------------------------------------------------------------------
  let disconnected = false;

  /**
   * Reconcile the DB with the registry after this socket goes away.
   * Split out so the connect path can re-run it if the disconnect beat the
   * initial "online" write (see the note below).
   */
  const applyDisconnect = async () => {
    const stillOnline = presence.isOnline(userId);

    try {
      if (!stillOnline) {
        // Guard on socketId: a fast refresh can land the new socket's connect
        // *before* the old socket's disconnect. Without the filter the stale
        // disconnect wipes a user who is demonstrably online.
        await User.updateOne(
          { _id: userId, socketId: socket.id },
          { $set: { socketId: null, status: 'offline', lastActive: Date.now() } }
        );

        broadcastPresenceToFriends(io, userId, {
          userId,
          socketId: null,
          status: 'offline',
          lastActive: Date.now()
        });
      } else {
        // Other tabs are still live — keep the user online and re-point the
        // addressable socket id at one that actually exists.
        const nextSocketId = presence.getPrimarySocketId(userId);
        await User.updateOne(
          { _id: userId, socketId: socket.id },
          { $set: { socketId: nextSocketId, lastActive: Date.now() } }
        );

        if (nextSocketId) {
          broadcastPresenceToFriends(io, userId, {
            userId,
            socketId: nextSocketId,
            status: 'online',
            lastActive: Date.now()
          });
        }
      }
    } catch (err) {
      console.error('Error updating user status on disconnect:', err.message);
    }
  };

  socket.on('disconnect', async () => {
    clearInterval(heartbeatInterval);
    disconnected = true;
    presence.unregisterSocket(userId, socket.id);
    await applyDisconnect();
  });

  try {
    const now = Date.now();
    await User.updateOne(
      { _id: userId },
      { $set: { socketId: socket.id, status: 'online', lastActive: now } }
    );

    // The disconnect may already have fired and run its offline write while
    // the query above was in flight — in which case its `socketId: socket.id`
    // filter matched nothing (the DB still held the previous value) and the
    // write above has just resurrected a socket that no longer exists. Redo
    // the reconciliation now that the row definitely says socket.id.
    if (disconnected) {
      await applyDisconnect();
      return;
    }

    // Only announce the offline -> online edge. A second tab shouldn't spam
    // every friend with a redundant "came online".
    if (becameOnline) {
      broadcastPresenceToFriends(io, userId, {
        userId,
        socketId: socket.id,
        status: 'online',
        lastActive: now
      });
    }

    await sendPresenceSnapshot(socket);
  } catch (err) {
    console.error('Error in socket connection:', err);
  }
};

module.exports = handleUserConnection;
module.exports.broadcastPresenceToFriends = broadcastPresenceToFriends;
