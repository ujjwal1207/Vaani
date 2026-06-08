/**
 * WebRTC ICE server configuration.
 *
 * STUN servers help peers discover their public IP/port (NAT traversal).
 * TURN servers relay media when direct peer-to-peer is impossible (symmetric
 * NATs, restrictive corporate firewalls, mobile carriers).
 *
 * Free TURN credentials below come from Open Relay (Metered.ca) — a public
 * service that works out of the box but is rate-limited. For production
 * usage register at https://www.metered.ca/tools/openrelay/ for higher
 * limits, or self-host coturn.
 *
 * You can override via env vars (Vite):
 *   VITE_TURN_URL, VITE_TURN_USERNAME, VITE_TURN_CREDENTIAL
 */

const customTurnUrl = import.meta.env?.VITE_TURN_URL
const customTurnUser = import.meta.env?.VITE_TURN_USERNAME
const customTurnCred = import.meta.env?.VITE_TURN_CREDENTIAL

const baseStunServers = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun4.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' }
]

// Open Relay free TURN (works out of the box, no signup required).
// These credentials are public per https://www.metered.ca/tools/openrelay/
const openRelayTurnServers = [
  {
    urls: 'turn:openrelay.metered.ca:80',
    username: 'openrelayproject',
    credential: 'openrelayproject'
  },
  {
    urls: 'turn:openrelay.metered.ca:443',
    username: 'openrelayproject',
    credential: 'openrelayproject'
  },
  {
    urls: 'turn:openrelay.metered.ca:443?transport=tcp',
    username: 'openrelayproject',
    credential: 'openrelayproject'
  }
]

const customTurnServers =
  customTurnUrl && customTurnUser && customTurnCred
    ? [{ urls: customTurnUrl, username: customTurnUser, credential: customTurnCred }]
    : []

export const ICE_SERVERS = [
  ...baseStunServers,
  ...(customTurnServers.length > 0 ? customTurnServers : openRelayTurnServers)
]

/**
 * Default RTCPeerConnection configuration. Pass to `new RTCPeerConnection(...)`.
 */
export const RTC_CONFIG = {
  iceServers: ICE_SERVERS,
  iceCandidatePoolSize: 10,
  bundlePolicy: 'max-bundle',
  rtcpMuxPolicy: 'require',
  iceTransportPolicy: 'all' // 'relay' would force TURN (debugging only)
}

export default RTC_CONFIG
