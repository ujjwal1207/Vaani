import { io } from 'socket.io-client';
import { API_URL } from '../config';

// ---- Logging gates ----
// Event-level logs are noisy and break under streaming audio (binary payloads
// fire ~25 times/sec). We keep them in dev only, and never log streamAudio.
const IS_DEV = typeof import.meta !== 'undefined' && import.meta.env?.DEV
const NOISY_EVENTS = new Set(['streamAudio', 'streamInterim'])
const shouldLogEvent = event => IS_DEV && !NOISY_EVENTS.has(event)
const summarize = arg => {
  if (arg == null) return 'no data'
  if (arg instanceof ArrayBuffer) return `<ArrayBuffer ${arg.byteLength}B>`
  if (ArrayBuffer.isView(arg)) return `<${arg.constructor.name} ${arg.byteLength}B>`
  try {
    return JSON.stringify(arg).slice(0, 160)
  } catch {
    return '<unserializable>'
  }
}

/**
 * Socket.IO Connection Manager
 *
 * This utility provides a robust way to manage Socket.IO connections, with a
 * polling fallback for hosts and proxies that block or drop WebSocket upgrades.
 */
class SocketManager {
  constructor() {
    this.socket = null;
    this.token = null;
    this.baseUrl = API_URL;
    this.eventHandlers = new Map();
    this.isConnected = false;
    this.attemptCount = 0;
    this.maxAttempts = parseInt(import.meta.env.VITE_SOCKET_RECONNECTION_ATTEMPTS || 10);
    this.useWebSocket = true; // Start with WebSockets enabled
  }

  /**
   * Initialize the socket connection.
   *
   * Idempotent for the same token: React re-mounts (StrictMode double-invokes
   * effects in dev) used to tear down a healthy socket and build a new one,
   * which the server saw as disconnect-then-connect — presence flapping for
   * every friend watching.
   *
   * @param {string} token - Authentication token
   * @returns {Object} - The socket instance
   */
  initialize(token) {
    if (this.socket && this.token === token && (this.socket.connected || this.socket.active)) {
      return this.socket;
    }

    this.token = token;
    this.connect();
    return this.socket;
  }

  /**
   * Connect to the Socket.IO server
   */
  connect() {
    // Tear down the socket only — NOT the session state. `cleanup()` clears
    // the token and the transport preference, which would blank the auth
    // payload of the very connection we're about to open and undo the
    // polling fallback on every retry.
    this.teardownSocket();

    const transportOptions = this.useWebSocket
      ? ['polling', 'websocket'] // Try polling first, then upgrade to websocket
      : ['polling']; // Fallback to polling only if WebSockets fail
    
    const socketOptions = {
      auth: { token: this.token },
      path: '/socket.io',
      reconnection: true,
      reconnectionAttempts: this.maxAttempts,
      reconnectionDelay: parseInt(import.meta.env.VITE_SOCKET_RECONNECTION_DELAY || 2000),
      reconnectionDelayMax: 10000,
      timeout: parseInt(import.meta.env.VITE_SOCKET_TIMEOUT || 60000),
      transports: transportOptions,
      forceNew: true,
      autoConnect: true
    };

    console.log(`Connecting to socket with options:`, {
      url: this.baseUrl,
      ...socketOptions,
      auth: { token: '***' } // Don't log the actual token
    });

    this.socket = io(this.baseUrl, socketOptions);
    this.setupEventListeners();
  }

  /**
   * Set up event listeners for the socket
   */
  setupEventListeners() {
    this.socket.on('connect', () => {
      console.log(`Socket connected with ID: ${this.socket.id}`);
      console.log(`Using transport: ${this.socket.io.engine.transport.name}`);
      this.isConnected = true;
      this.attemptCount = 0;

      // Re-register all event handlers to ensure they work with the new socket connection
      this.reregisterAllEventHandlers();

      this.triggerEvent('connect');
    });

    this.socket.io.engine.on('upgrade', () => {
      console.log(`Socket transport upgraded to: ${this.socket.io.engine.transport.name}`);
    });

    this.socket.on('connect_error', (err) => {
      console.error('Socket connection error:', err.message);
      this.isConnected = false;
      this.attemptCount++;
      this.triggerEvent('connect_error', err);

      // An auth failure is terminal — retrying (and worse, downgrading the
      // transport and retrying) just hammers the server with a token it has
      // already rejected. Let the app log the user out instead.
      if (/auth/i.test(err.message || '')) {
        console.warn('Socket authentication rejected; not retrying');
        this.socket.disconnect();
        return;
      }

      // If we're having WebSocket issues, retry with polling only
      if (
        this.useWebSocket &&
        (err.message?.includes('websocket') || this.attemptCount >= 3)
      ) {
        console.log('WebSocket connection failed, falling back to polling transport');
        this.useWebSocket = false;
        this.socket.disconnect();

        // Wait before reconnecting
        setTimeout(() => {
          this.connect();
        }, 1000);
      }
    });

    this.socket.on('disconnect', (reason) => {
      console.log(`Socket disconnected. Reason: ${reason}`);
      this.isConnected = false;
      this.triggerEvent('disconnect', reason);

      // 'io server disconnect' means the server closed us deliberately and
      // socket.io will NOT auto-reconnect. Reconnect manually, otherwise the
      // client sits there silently offline until a full page reload.
      if (reason === 'io server disconnect' && this.token) {
        setTimeout(() => this.socket?.connect(), 1000);
      }
    });

    // Add more built-in events as needed
  }

  /**
   * Reregister all event handlers with the socket
   * This is needed when the socket connection is reestablished
   */
  reregisterAllEventHandlers() {
    // First remove all existing socket listeners except built-in ones
    if (this.socket) {
      for (const [event] of this.eventHandlers.entries()) {
        if (!['connect', 'connect_error', 'disconnect'].includes(event)) {
          this.socket.removeAllListeners(event);
        }
      }
      
      // Then re-add them
      for (const event of this.eventHandlers.keys()) {
        if (!['connect', 'connect_error', 'disconnect'].includes(event)) {
          // Only register socket event once for each event type
          this.socket.on(event, (...args) => {
            if (shouldLogEvent(event)) {
              console.log(`Received '${event}':`, summarize(args[0]));
            }
            this.triggerEvent(event, ...args);
          });
        }
      }
    }
  }

  /**
   * Register event handlers
   * @param {string} event - Event name
   * @param {Function} handler - Event handler function
   */
  on(event, handler) {
    if (!this.eventHandlers.has(event)) {
      this.eventHandlers.set(event, []);
      
      // Only register socket listener for custom events (not built-in ones we handle above)
      if (!['connect', 'connect_error', 'disconnect'].includes(event)) {
        this.socket?.on(event, (...args) => {
          if (shouldLogEvent(event)) {
            console.log(`Received '${event}':`, summarize(args[0]));
          }
          this.triggerEvent(event, ...args);
        });
      }
    }

    this.eventHandlers.get(event).push(handler);
  }

  /**
   * Remove event handlers
   * @param {string} event - Event name
   * @param {Function} [handler] - Optional specific handler to remove
   */
  off(event, handler) {
    if (!this.eventHandlers.has(event)) {
      return;
    }
    
    if (handler) {
      // Remove specific handler
      const handlers = this.eventHandlers.get(event);
      const index = handlers.indexOf(handler);
      if (index !== -1) handlers.splice(index, 1);
    } else {
      // Remove all handlers for this event but keep the socket listener
      this.eventHandlers.set(event, []);
    }
  }

  /**
   * Trigger event handlers
   * @param {string} event - Event name
   * @param {...any} args - Event arguments
   */
  triggerEvent(event, ...args) {
    if (!this.eventHandlers.has(event)) return;
    const handlers = this.eventHandlers.get(event);
    handlers.forEach(handler => {
      try {
        handler(...args);
      } catch (error) {
        console.error(`Error in '${event}' event handler:`, error);
      }
    });
  }

  /**
   * Emit an event to the server
   * @param {string} event - Event name
   * @param {...any} args - Event arguments
   */
  emit(event, ...args) {
    // Trust the socket itself, not the cached flag — `isConnected` can lag a
    // reconnect by a tick and silently swallow a message the socket could
    // have delivered.
    if (!this.socket?.connected) {
      console.warn(`Cannot emit ${event}: Socket is not connected, current state:`, {
        socketExists: !!this.socket,
        connected: this.isConnected,
        socketConnected: this.socket?.connected
      });
      return false;
    }
    
    try {
      if (shouldLogEvent(event)) {
        console.log(`Emitting '${event}':`, summarize(args[0]));
      }
      this.socket.emit(event, ...args);
      return true;
    } catch (error) {
      console.error(`Error emitting ${event}:`, error);
      return false;
    }
  }

  /**
   * Clean up the socket connection
   */
  teardownSocket() {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.isConnected = false;
  }

  /**
   * Fully end the session: drop the socket and forget the token.
   * Call this on logout — leaving the socket connected is what kept a
   * signed-out user showing as online to their contacts.
   */
  cleanup() {
    console.log('Cleaning up socket connection');
    this.teardownSocket();
    this.token = null;
    this.attemptCount = 0;
    // Give WebSockets another chance on the next session. Once this latched to
    // false it stayed false for the life of the tab, pinning every later
    // connection to long-polling after a single transient failure.
    this.useWebSocket = true;
  }

  /**
   * Get the current socket instance
   * @returns {Object|null} - The socket instance
   */
  getSocket() {
    return this.socket;
  }
  
  /**
   * Check if the socket is connected
   * @returns {boolean} - True if connected
   */
  isSocketConnected() {
    return this.isConnected && this.socket?.connected;
  }
}

// Create a singleton instance
const socketManager = new SocketManager();

export default socketManager; 