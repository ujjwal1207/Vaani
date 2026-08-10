/**
 * Central presence registry.
 *
 * Presence is derived from *live socket connections only* — never from HTTP
 * calls. Previously `login` and `getMe` wrote `status: 'online'` straight to
 * Mongo, so anyone who merely loaded the app (or logged in and closed the tab
 * before the socket handshake finished) stayed "online" forever.
 *
 * The registry maps userId -> Set(socketId) so a user with several tabs open
 * only goes offline when their *last* socket disconnects.
 */

// userId (string) -> Set<socketId>
const userSockets = new Map();

// How long a DB `lastActive` stamp stays trustworthy. Must be comfortably
// larger than HEARTBEAT_INTERVAL_MS in socket/userHandler.js, otherwise a
// genuinely-connected user flaps to "offline" right before each heartbeat.
const PRESENCE_STALE_MS = parseInt(process.env.PRESENCE_STALE_MS || 3 * 60 * 1000, 10);

const key = userId => (userId == null ? null : userId.toString());

/**
 * Record a live socket for a user.
 * @returns {boolean} true if this is the user's first socket (offline -> online)
 */
const registerSocket = (userId, socketId) => {
  const id = key(userId);
  if (!id || !socketId) return false;

  let sockets = userSockets.get(id);
  if (!sockets) {
    sockets = new Set();
    userSockets.set(id, sockets);
  }

  const wasEmpty = sockets.size === 0;
  sockets.add(socketId);
  return wasEmpty;
};

/**
 * Drop a socket for a user.
 * @returns {boolean} true if that was the user's last socket (online -> offline)
 */
const unregisterSocket = (userId, socketId) => {
  const id = key(userId);
  if (!id) return false;

  const sockets = userSockets.get(id);
  if (!sockets) return false;

  sockets.delete(socketId);
  if (sockets.size === 0) {
    userSockets.delete(id);
    return true;
  }
  return false;
};

const getSocketIds = userId => {
  const sockets = userSockets.get(key(userId));
  return sockets ? Array.from(sockets) : [];
};

/**
 * The socket used as the user's addressable endpoint (WebRTC offers, direct
 * messages). Most-recently registered wins, which matches "the tab you just
 * opened is the one you're calling from".
 */
const getPrimarySocketId = userId => {
  const sockets = getSocketIds(userId);
  return sockets.length ? sockets[sockets.length - 1] : null;
};

const isOnline = userId => getSocketIds(userId).length > 0;

const getOnlineUserIds = () => Array.from(userSockets.keys());

const clear = () => userSockets.clear();

/**
 * Presence as seen by HTTP read paths (`/api/auth/users`, `/api/friends`).
 *
 * A user counts as online only when all three agree: the DB says online, a
 * socket id is recorded, and the heartbeat is fresh. Any one of those alone
 * survives a crashed process and reports a ghost.
 *
 * @param {Object} userDoc - lean object or mongoose doc with status/socketId/lastActive
 * @param {number} [now]
 */
const isUserDocOnline = (userDoc, now = Date.now()) => {
  if (!userDoc) return false;

  // Same-process truth beats the DB — it can't be stale.
  const id = userDoc._id || userDoc.id;
  if (id && isOnline(id)) return true;

  if (userDoc.status !== 'online' || !userDoc.socketId) return false;

  const lastActive = userDoc.lastActive ? new Date(userDoc.lastActive).getTime() : 0;
  return now - lastActive < PRESENCE_STALE_MS;
};

/**
 * Normalize a user document for the wire: force `status`/`socketId` to agree
 * with real presence so the client never has to second-guess them.
 */
const withResolvedPresence = (userDoc, now = Date.now()) => {
  const plain = typeof userDoc?.toObject === 'function' ? userDoc.toObject() : { ...userDoc };
  const online = isUserDocOnline(plain, now);

  return {
    ...plain,
    status: online ? 'online' : 'offline',
    // A socket id on an offline user is a trap — callers use it as a call
    // target and the offer vanishes into a dead socket.
    socketId: online ? getPrimarySocketId(plain._id || plain.id) || plain.socketId : null
  };
};

module.exports = {
  registerSocket,
  unregisterSocket,
  getSocketIds,
  getPrimarySocketId,
  isOnline,
  getOnlineUserIds,
  clear,
  withResolvedPresence
};
