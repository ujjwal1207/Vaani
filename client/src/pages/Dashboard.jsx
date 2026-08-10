import React, { useState, useEffect, useRef } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "../contexts/TranslationContext";
import { useAuth } from "../contexts/AuthContext";
import Header from "../components/Header";
import ContactList from "../components/ContactList";
import MessageSection from "../components/MessageSection";
import socketManager from "../utils/socketManager";
import { RTC_CONFIG } from "../utils/webrtcConfig";
import Loader from "../components/Loader";
import CallLanguageModal from "../components/CallLanguageModal";
import { chatApi } from "../services/Api";
import { API_URL } from "../config";
import { isVoiceSupported, normalizeVoiceLanguageCode } from "../constants/supportedLanguages";

// Variable for socket instance
let socket;

const Dashboard = () => {
  const navigate = useNavigate();
  const { currentLanguage, changeLanguage } = useTranslation();
  // Auth is owned by AuthContext now. Dashboard used to re-fetch /me and keep
  // its own `user` + `isAuthenticated`, so the app had two disagreeing ideas
  // of who was signed in.
  const { user, setUser, token, isAuthenticated, logout } = useAuth();
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState([]);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [peerConnection, setPeerConnection] = useState(null);
  const [users, setUsers] = useState([]);
  const [selectedUser, setSelectedUser] = useState(null);
  const [rooms, setRooms] = useState([]);
  const [selectedRoom, setSelectedRoom] = useState(null);
  const [isCallActive, setIsCallActive] = useState(false);
  // 'audio' | 'video' while a call is live. Drives the in-call UI: voice
  // calls used to render the same two <video> panels as video calls — with
  // no video tracks in the streams they were just black boxes.
  const [activeCallType, setActiveCallType] = useState(null);
  const [incomingCall, setIncomingCall] = useState(null);
  const [isOnline, setIsOnline] = useState(true);
  const [file, setFile] = useState(null);
  const [showSidebar, setShowSidebar] = useState(false);
  // No typing-indicator events exist on either side yet, so this never flips.
  // Kept as a prop so MessageSection's indicator is ready to wire up.
  const [isTyping] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [callInfo, setCallInfo] = useState(null);
  const [preCallLanguage, setPreCallLanguage] = useState(null);
  const [pendingCall, setPendingCall] = useState(null); // { type } shown in CallLanguageModal
  const [loading, setLoading] = useState(true);
  const [loadingMessage, setLoadingMessage] = useState("Authenticating...");

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);

  // Mirrors of the peer connection / local stream so the unmount cleanup sees
  // the current values instead of the ones captured on first render.
  const peerConnectionRef = useRef(null);
  const localStreamRef = useRef(null);

  // The socket effect keys on [isAuthenticated, token], so anything it calls
  // would otherwise be frozen at that render. These refs keep the reconnect
  // handler pointed at the live closures and current state.
  const fetchUsersRef = useRef(null);
  const setupWebRTCRef = useRef(null);
  const isCallActiveRef = useRef(false);
  // endCall runs from long-lived callbacks (pc.onconnectionstatechange, catch
  // blocks) whose closures predate the setState calls that populated these.
  // Reading state there saw nulls, so tracks were never stopped (camera stayed
  // on) and the language was never restored. Mirror them into refs.
  const callInfoRef = useRef(null);
  const preCallLanguageRef = useRef(null);
  const selectedUserRef = useRef(null);
  const endCallRef = useRef(null);
  const currentLanguageRef = useRef(currentLanguage);

  useEffect(() => {
    currentLanguageRef.current = currentLanguage;
  }, [currentLanguage]);

  useEffect(() => {
    callInfoRef.current = callInfo;
  }, [callInfo]);

  useEffect(() => {
    preCallLanguageRef.current = preCallLanguage;
  }, [preCallLanguage]);

  useEffect(() => {
    selectedUserRef.current = selectedUser;
  }, [selectedUser]);

  useEffect(() => {
    peerConnectionRef.current = peerConnection;
  }, [peerConnection]);

  useEffect(() => {
    localStreamRef.current = localStream;
  }, [localStream]);

  useEffect(() => {
    isCallActiveRef.current = isCallActive;
  }, [isCallActive]);

  // Add function to save chat state
  const saveChatState = (user, room) => {
    if (user) {
      localStorage.setItem("selectedUser", JSON.stringify(user));
      localStorage.removeItem("selectedRoom");
    } else if (room) {
      localStorage.setItem("selectedRoom", room);
      localStorage.removeItem("selectedUser");
    }
  };

  // Add function to restore chat state
  const restoreChatState = () => {
    const savedUser = localStorage.getItem("selectedUser");
    const savedRoom = localStorage.getItem("selectedRoom");

    if (savedUser) {
      setSelectedUser(JSON.parse(savedUser));
    } else if (savedRoom) {
      setSelectedRoom(savedRoom);
    }
  };

  // Load the dashboard's own data once the session is available.
  // ProtectedRoute guarantees `user` and `token` are set before we mount, so
  // there's no token check or /me round-trip here any more.
  useEffect(() => {
    if (!user) return;

    let cancelled = false;

    const bootstrap = async () => {
      try {
        setLoadingMessage("Restoring your conversations...");
        restoreChatState();

        setLoadingMessage("Loading your contacts...");
        await fetchUsers(user);
        await fetchRooms();

        if (!cancelled) setLoading(false);
      } catch (err) {
        console.error("Error loading dashboard data:", err);
        // A failed contacts fetch is not a reason to sign out — only a 401 is,
        // and AuthContext's interceptor already handles that.
        if (!cancelled) setLoading(false);
      }
    };

    bootstrap();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?._id]);

  // Update user's preferred language when currentLanguage changes
  useEffect(() => {
    if (user && currentLanguage && user.preferredLanguage !== currentLanguage) {
      setUser(prevUser => ({
        ...prevUser,
        preferredLanguage: currentLanguage
      }));
    }
  }, [currentLanguage, user]);

  // ---------------------------------------------------------------------
  // Socket lifecycle
  //
  // This effect keys on `token` alone. It used to depend on the whole `user`
  // object while a separate effect called setUser() whenever the language
  // changed — so picking a language re-ran the cleanup, called
  // socketManager.cleanup(), and killed the connection. Nothing re-opened it,
  // leaving the user silently disconnected for the rest of the session.
  // ---------------------------------------------------------------------
  useEffect(() => {
    if (!isAuthenticated || !token) return undefined;

    console.log("Initializing socket connection...");
    socket = socketManager.initialize(token);

    const handleConnect = () => {
      console.log("Socket connected with ID:", socket?.id);
      clearTimeout(presenceGraceTimer);
      setIsOnline(true);
      // Contact presence may have changed while we were disconnected, and any
      // userStatusChanged events in that window were missed entirely.
      // Called via the ref so it sees the CURRENT selectedUser, not the one
      // captured when this effect last ran.
      fetchUsersRef.current?.().catch((err) =>
        console.warn("Could not refresh contacts after reconnect:", err.message)
      );

      // Don't rebuild WebRTC underneath a live call. This effect only re-runs
      // on token change, so `setupWebRTC` here is pinned to a render where
      // peerConnection and selectedUser were both null — calling it during an
      // active call leaked the real connection (its `if (peerConnection)`
      // guard saw null) and replaced it with a track-less one whose
      // onicecandidate had no target, silently killing the call.
      if (isCallActiveRef.current) {
        console.log("Reconnected during an active call — leaving WebRTC alone");
        return;
      }
      setupWebRTCRef.current?.();
    };

    const handleConnectError = (err) => {
      console.error("Socket connection error:", err.message);
      setIsOnline(false);

      // Server rejects the handshake with "Authentication error: ..." — treat
      // any auth failure as a dead session, not just the exact old string.
      if (/authentication/i.test(err.message || "")) {
        logout();
        navigate("/login", { replace: true });
      }
    };

    // While our own socket is down we receive no presence events, so any
    // "online" dot still on screen is just a stale memory. Rather than lie,
    // fall back to offline — but only after a grace period, so a 2-second
    // transport blip doesn't flash the whole contact list.
    let presenceGraceTimer = null;

    const handleDisconnect = (reason) => {
      console.log("Socket disconnected, reason:", reason);
      setIsOnline(false);

      clearTimeout(presenceGraceTimer);
      presenceGraceTimer = setTimeout(() => {
        setUsers((prevUsers) =>
          prevUsers.map((u) =>
            u.status === "online" ? { ...u, status: "offline", socketId: null } : u
          )
        );
      }, 5000);
    };

    const handleStatusChange = (data) => {
      console.log("User status changed:", data);
      setUsers((prevUsers) =>
        prevUsers.map((u) =>
          u.id === data.userId
            ? {
                ...u,
                socketId: data.socketId,
                status: data.status,
                lastSeen: data.lastActive ? new Date(data.lastActive) : u.lastSeen,
              }
            : u
        )
      );
    };

    // Sent by the server right after the handshake: who among my contacts is
    // online *right now*. Without it, contacts already online before we
    // connected looked offline until the next 30s poll.
    const handlePresenceSnapshot = (snapshot) => {
      if (!Array.isArray(snapshot)) return;
      const onlineById = new Map(snapshot.map((entry) => [entry.userId, entry]));

      setUsers((prevUsers) =>
        prevUsers.map((u) => {
          const entry = onlineById.get(u.id);
          return entry
            ? { ...u, status: "online", socketId: entry.socketId }
            : { ...u, status: "offline", socketId: null };
        })
      );
    };

    socketManager.on("connect", handleConnect);
    socketManager.on("connect_error", handleConnectError);
    socketManager.on("disconnect", handleDisconnect);
    socketManager.on("userStatusChanged", handleStatusChange);
    socketManager.on("presenceSnapshot", handlePresenceSnapshot);

    // Already connected (e.g. a re-mount reused the live socket)? The
    // 'connect' event has been and gone, so run the handler once by hand.
    if (socketManager.isSocketConnected()) handleConnect();

    return () => {
      clearTimeout(presenceGraceTimer);
      socketManager.off("connect", handleConnect);
      socketManager.off("connect_error", handleConnectError);
      socketManager.off("disconnect", handleDisconnect);
      socketManager.off("userStatusChanged", handleStatusChange);
      socketManager.off("presenceSnapshot", handlePresenceSnapshot);
      // NOTE: no socketManager.cleanup() here. Tearing the socket down on
      // every re-render of this effect is what caused the presence flapping.
      // The socket is owned by the session and is closed by logout().
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, token]);

  // Release media/WebRTC resources when the dashboard itself unmounts.
  useEffect(() => {
    return () => {
      // Logging out / navigating away mid-call: tell the peer before closing,
      // or they sit in a frozen call until their ICE backstop fires. The emit
      // is a no-op if the socket is already gone (logout disconnects first).
      const peer = callInfoRef.current;
      if (peer?.socketId) {
        socketManager.emit("callEnded", {
          targetId: peer.socketId,
          reason: "Peer left",
        });
      }
      peerConnectionRef.current?.close();
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  // Set up message listeners
  useEffect(() => {
    if (!socket) return;

    const handleReceiveMessage = (message) => {
      setMessages((prevMessages) => {
        const exists = prevMessages.some((msg) => msg._id === message._id);
        if (exists) return prevMessages;
        return [...prevMessages, message];
      });
    };

    socketManager.on("receiveMessage", handleReceiveMessage);

    // Wrap rather than passing `fetchUsers` directly — the socket hands the
    // event payload to the listener, and an unhandled rejection here used to
    // surface as a bare console error.
    // Via the ref for the same reason as the poll and the reconnect handler:
    // this effect is keyed on [socket], so a directly-captured fetchUsers would
    // permanently see the selectedUser from that render (usually null) and
    // never re-point its socketId.
    const refreshContacts = () => {
      fetchUsersRef.current?.().catch((err) =>
        console.warn("Contact refresh failed:", err.message)
      );
    };

    socketManager.on("userJoined", refreshContacts);
    socketManager.on("userLeft", refreshContacts);

    // Remove only this effect's own handlers — a bare off(event) clears every
    // listener for that event, including ones other effects registered.
    return () => {
      socketManager.off("receiveMessage", handleReceiveMessage);
      socketManager.off("userJoined", refreshContacts);
      socketManager.off("userLeft", refreshContacts);
    };
  }, [socket]);

  // Fetch chat history when user or room is selected
  useEffect(() => {
    if (!isAuthenticated) return;
    if (selectedUser) {
      fetchChatHistory(selectedUser.id);
    } else if (selectedRoom) {
      fetchChatHistory(null, selectedRoom);
    }
  }, [selectedUser, selectedRoom, isAuthenticated]);

  // WebRTC setup
  const setupWebRTC = async () => {
    try {
      if (peerConnection) {
        peerConnection.close();
      }

      // Create peer connection with the shared ICE config (STUN + TURN).
      // Defined in utils/webrtcConfig.js so it can be tuned in one place.
      const pc = new RTCPeerConnection({
        ...RTC_CONFIG,
        sdpSemantics: "unified-plan",
        rtcAudioJitterBufferMaxPackets: 500,
        rtcAudioJitterBufferFastAccelerate: true,
      });

      // Create new MediaStream for remote tracks with specific audio constraints
      const newRemoteStream = new MediaStream();
      setRemoteStream(newRemoteStream);

      pc.ontrack = (event) => {
        console.log("Received remote track:", event.track.kind);

        // Only handle video tracks here, audio is handled separately
        if (event.track.kind === "video") {
          newRemoteStream.addTrack(event.track);
        }

        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = newRemoteStream;
        }
      };

      // Add specific audio handling configuration
      pc.addTransceiver("audio", {
        direction: "sendrecv",
        streams: [newRemoteStream],
      });

      // Connection state monitoring with reconnection
      pc.onconnectionstatechange = () => {
        console.log("Connection state:", pc.connectionState);

        if (pc.connectionState === "connected") {
          console.log("WebRTC connection established successfully");
        } else if (pc.connectionState === "disconnected") {
          console.log(
            "WebRTC connection disconnected, attempting to recover..."
          );
          // Could implement reconnection logic here
        } else if (["failed", "closed"].includes(pc.connectionState)) {
          console.log("WebRTC connection failed or closed");
          // Via the ref: this handler was created in a render where
          // localStream/peerConnection/preCallLanguage were all null, so the
          // captured endCall stopped no tracks (camera light stayed on) and
          // restored no language.
          endCallRef.current?.();
        }
      };

      // ICE candidate handling.
      //
      // Target resolution order matters. startCall calls setSelectedUser() with
      // the freshly-fetched socketId and then setupWebRTC() in the SAME
      // closure, so `selectedUser` here is the pre-update object — trickled
      // candidates went to a dead socket and the call connected with no media.
      pc.onicecandidate = (event) => {
        const targetId =
          callInfoRef.current?.socketId || selectedUserRef.current?.socketId;
        if (event.candidate && targetId) {
          console.log("Sending ICE candidate:", event.candidate);
          socketManager.emit("iceCandidate", {
            candidate: event.candidate,
            targetId,
          });
        } else if (event.candidate) {
          console.warn("Dropping ICE candidate — no known peer socket id");
        }
      };

      // ICE gathering state monitoring
      pc.onicegatheringstatechange = () => {
        console.log("ICE gathering state:", pc.iceGatheringState);
      };

      // ICE connection state monitoring
      pc.oniceconnectionstatechange = () => {
        console.log("ICE connection state:", pc.iceConnectionState);

        if (pc.iceConnectionState === "failed") {
          console.log("ICE connection failed, attempting to restart ICE...");
          pc.restartIce();
        }
      };

      // Set peer connection state
      setPeerConnection(pc);

      // Set up socket event handlers for signaling
      if (socket) {
        // Remove existing listeners first
        socketManager.off("offer");
        socketManager.off("answer");
        socketManager.off("iceCandidate");

        // Handle incoming offers
        socketManager.on("offer", async ({ offer, from, type }) => {
          console.log("Received offer from:", from, "type:", type);
          if (pc.signalingState !== "stable") {
            console.log("Cannot handle offer in state:", pc.signalingState);
            return;
          }
          setIncomingCall({ from, offer, type });
        });

        // Handle incoming answers
        socketManager.on("answer", async ({ answer }) => {
          console.log("Received answer, signaling state:", pc.signalingState);
          try {
            if (pc && pc.signalingState !== "closed") {
              await pc.setRemoteDescription(new RTCSessionDescription(answer));
              console.log("Set remote description successfully");
            }
          } catch (error) {
            console.error("Error setting remote description:", error);
          }
        });

        // Handle incoming ICE candidates
        socketManager.on("iceCandidate", async ({ candidate }) => {
          console.log("Received ICE candidate");
          try {
            if (pc && pc.remoteDescription) {
              await pc.addIceCandidate(new RTCIceCandidate(candidate));
              console.log("Added ICE candidate successfully");
            } else {
              console.log("Skipping ICE candidate - no remote description");
            }
          } catch (error) {
            console.error("Error adding ICE candidate:", error);
          }
        });
      }

      return pc;
    } catch (error) {
      console.error("Error setting up WebRTC:", error);
      handleCallError(error);
      return null;
    }
  };

  // Fetch users (now returns only friends/contacts)
  const fetchUsers = async () => {
    try {
      const res = await axios.get(`${API_URL}/api/auth/users`);

      // The server now resolves presence itself (live socket registry + a
      // freshness window on lastActive) and nulls out socketId for anyone
      // offline, so `status` can be trusted verbatim. The old client-side
      // `status === "online" && socketId` guard was papering over a server
      // that reported stale flags.
      const mappedUsers = res.data.map((u) => ({
        id: u._id,
        name: u.username || 'Unknown',
        socketId: u.socketId,
        status: u.status === "online" ? "online" : "offline",
        lastSeen: u.lastActive ? new Date(u.lastActive) : new Date(),
        avatar: (u.username && u.username.charAt(0).toUpperCase()) || 'U',
        preferredLanguage: u.preferredLanguage,
      }));

      // Re-point the selected contact at its latest socket id.
      //
      // Read from the ref, not from state. fetchUsers runs from long-lived
      // callers (the 30s poll, the reconnect handler, userJoined/userLeft)
      // whose captured `selectedUser` is frozen at whatever it was when that
      // caller was created — usually null. Callers that clear the selection
      // also clear this ref synchronously, so a delete can't be undone here.
      const current = selectedUserRef.current;
      if (current) {
        const updatedSelectedUser = mappedUsers.find((u) => u.id === current.id);
        if (
          updatedSelectedUser &&
          updatedSelectedUser.socketId !== current.socketId
        ) {
          console.log(
            "Updating selected user socket ID from",
            current.socketId,
            "to",
            updatedSelectedUser.socketId
          );
          selectedUserRef.current = updatedSelectedUser;
          setSelectedUser(updatedSelectedUser);
        }
      }

      setUsers(mappedUsers);
      return mappedUsers;
    } catch (error) {
      console.error("Error fetching users:", error);
      throw error;
    }
  };

  // Keep the "latest closure" refs current. No dep array — this runs after
  // every render, so the long-lived socket effect and the 30s poll always
  // invoke a version of these functions that can see the current
  // selectedUser / peerConnection.
  useEffect(() => {
    fetchUsersRef.current = fetchUsers;
    setupWebRTCRef.current = setupWebRTC;
    endCallRef.current = endCall;
  });

  // Handle adding new user to contacts
  const handleUserAdded = (newUser) => {
    setUsers(prevUsers => {
      // Check if user already exists
      const exists = prevUsers.some(u => u.id === newUser.id);
      if (exists) return prevUsers;
      
      // Add new user to the list
      return [...prevUsers, newUser];
    });
  };

  // Handle deleting conversation
  const handleDeleteConversation = async (type, id) => {
    try {
      await chatApi.deleteConversation(type, id);
      
      // Clear messages if the deleted conversation is currently selected.
      // The ref is cleared synchronously so the refetch below cannot resurrect
      // the selection from a stale value.
      if (type === 'user' && selectedUser?.id === id) {
        selectedUserRef.current = null;
        setSelectedUser(null);
        setMessages([]);
      } else if (type === 'room' && selectedRoom === id) {
        setSelectedRoom(null);
        setMessages([]);
      }
      
      // Refresh the conversation list. Via the ref so the refetch sees the
      // cleared selection — calling fetchUsers directly used this closure's
      // `selectedUser` (still the just-deleted contact) and re-selected it,
      // making the conversation snap back moments after being removed.
      if (type === 'user') {
        fetchUsersRef.current?.();
      } else if (type === 'room') {
        fetchRooms();
      }
      
      console.log(`${type} conversation deleted successfully`);
    } catch (error) {
      console.error('Error deleting conversation:', error);
    }
  };

  // Periodic reconciliation of contact presence.
  //
  // Presence normally arrives over the socket (presenceSnapshot on connect,
  // userStatusChanged on every edge), so this is only a safety net for events
  // dropped while the tab was backgrounded. Keyed on the user id rather than
  // the user object — depending on the object rebuilt this interval every time
  // the language preference changed.
  useEffect(() => {
    if (!isAuthenticated) return undefined;

    // Via the ref: the interval is created once, so calling `fetchUsers`
    // directly would poll with a closure permanently pinned to the initial
    // selectedUser (null) and never re-point its socketId.
    const interval = setInterval(() => {
      fetchUsersRef.current?.().catch((err) =>
        console.warn("Presence refresh failed:", err.message)
      );
    }, 30000);

    return () => clearInterval(interval);
  }, [isAuthenticated, user?._id]);

  // Fetch rooms
  const fetchRooms = async () => {
    try {
      const res = await axios.get(`${API_URL}/api/chat/rooms`);
      setRooms(res.data);
      return res.data;
    } catch (error) {
      console.error("Error fetching rooms:", error);
      throw error;
    }
  };

  // Fetch chat history
  const fetchChatHistory = async (userId = null, roomId = null) => {
    try {
      let url = `${API_URL}/api/chat/history`;
      if (userId) {
        url += `?userId=${userId}`;
      } else if (roomId) {
        url += `?roomId=${roomId}`;
      } else {
        return [];
      }

      const res = await axios.get(url);
      setMessages(res.data);
      return res.data;
    } catch (error) {
      console.error("Error fetching chat history:", error);
      throw error;
    }
  };

  // Handle file change
  const handleFileChange = (e) => {
    if (e.target.files[0]) {
      setFile(e.target.files[0]);
    }
  };

  // Send message
  const sendMessage = async () => {
    if (!message.trim() && !file) return;

    try {
      if (message.trim()) {
        if (!selectedUser && !selectedRoom) return;

        const messageData = {
          message: message.trim(),
          ...(selectedUser
            ? { receiverId: selectedUser.id }
            : { roomId: selectedRoom }),
        };

        if (!socket?.connected) {
          alert("Connection lost. Please refresh the page.");
          return;
        }

        socketManager.emit("sendMessage", messageData);
      }

      if (file) {
        const tempMsg = {
          _id: `temp-${Date.now()}`,
          sender: user.id,
          content: `File: ${file.name}`,
          timestamp: new Date().toISOString(),
        };

        setMessages((prev) => [...prev, tempMsg]);
      }

      setMessage("");
      setFile(null);
    } catch (error) {
      console.error("Error in sendMessage:", error);
      alert("Failed to send message. Please try again.");
    }
  };

  // Enhanced function to get user media with optimized constraints
  const getOptimizedUserMedia = async (type = "video") => {
    const constraints = {
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
      video:
        type === "video"
          ? {
              width: { ideal: 640, max: 1280 },
              height: { ideal: 480, max: 720 },
              frameRate: { ideal: 24, max: 30 },
              facingMode: "user",
            }
          : false,
    };

    try {
      // Request media with constraints
      const stream = await navigator.mediaDevices.getUserMedia(constraints);

      // Configure audio tracks for better quality
      stream.getAudioTracks().forEach((track) => {
        const settings = track.getSettings();
        console.log("Audio track settings:", settings);

        // Some browsers support additional constraints
        try {
          if ("applyConstraints" in track) {
            track.applyConstraints({
              echoCancellation: true,
              noiseSuppression: true,
            });
          }
        } catch (constraintErr) {
          console.warn(
            "Could not apply additional audio constraints:",
            constraintErr
          );
        }
      });

      // Configure video tracks if present
      if (type === "video") {
        stream.getVideoTracks().forEach((track) => {
          const settings = track.getSettings();
          console.log("Video track settings:", settings);
        });
      }

      return stream;
    } catch (error) {
      console.error("Error getting user media:", error);
      throw error;
    }
  };

  // Open language picker before starting a call. MessageSection calls this
  // via the `startCall` prop; the actual WebRTC handshake runs in `startCall`
  // once the user confirms a voice-supported language.
  const requestCall = (type = "video") => {
    if (!selectedUser) {
      alert("Please select a user to call");
      return;
    }
    setPendingCall({ type });
  };

  const confirmCallLanguage = async (chosenLanguage) => {
    const type = pendingCall?.type || "video";
    setPendingCall(null);

    const normalized = normalizeVoiceLanguageCode(chosenLanguage);
    if (normalized !== currentLanguage) {
      // Remember the message-translation language so it's restored after the
      // call ends. The "callEnded" handler already does this for incoming
      // calls; setting it here covers outgoing calls too.
      setPreCallLanguage(currentLanguage);
      try {
        await changeLanguage(normalized);
      } catch (err) {
        console.warn("Failed to switch language before call:", err);
      }
    }

    // Pass the chosen language explicitly. `changeLanguage` is a React state
    // setter, so `currentLanguage` is STILL the old value inside this closure
    // even after awaiting it — startCall would otherwise announce the stale
    // message-translation language as the caller's call language. That is how
    // picking French for a call while chatting in Bhojpuri got the other side
    // speaking Bhojpuri back at you.
    await startCall(type, normalized);
  };

  // Start call
  const startCall = async (type = "video", callLanguage) => {
    if (!selectedUser) {
      console.error("No user selected");
      alert("Please select a user to call");
      return;
    }

    // Refresh user list to get the latest socket ID
    try {
      const updatedUsers = await fetchUsers();
      const latestSelectedUser = updatedUsers.find(
        (u) => u.id === selectedUser.id
      );

      if (!latestSelectedUser) {
        console.error("Selected user not found in updated user list");
        alert("User not found. Please select another user.");
        return;
      }

      if (!latestSelectedUser.socketId) {
        console.error("No socket ID for selected user:", latestSelectedUser);
        alert("Cannot start call - user is not connected");
        return;
      }

      if (latestSelectedUser.socketId !== selectedUser.socketId) {
        console.log(
          "Updating target socket ID from",
          selectedUser.socketId,
          "to",
          latestSelectedUser.socketId
        );
        setSelectedUser(latestSelectedUser);
      }

      // Use the latest selectedUser for the call
      const targetUser = latestSelectedUser;

      // Clean up any existing call. Keep the language the user just chose,
      // don't send a hangup (no live call yet), and keep the call-state slots.
      endCall({ restoreLanguage: false, notifyPeer: false, resetCallState: false });

      // Record who we are calling. Without this the caller had no `callInfo`
      // at all, so pressing End Call emitted nothing and the callee was left
      // in a call that never ended.
      const peerInfo = {
        id: targetUser.id,
        name: targetUser.name,
        socketId: targetUser.socketId,
        preferredLanguage: targetUser.preferredLanguage,
      };
      callInfoRef.current = peerInfo;
      setCallInfo(peerInfo);
      preCallLanguageRef.current = preCallLanguageRef.current ?? currentLanguage;

      // Create RTCPeerConnection first
      const pc = await setupWebRTC();

      // Set up media stream — use the SAME optimized helper as answerCall.
      // The raw `{ audio: true }` constraint omits echoCancellation /
      // noiseSuppression / autoGainControl, which lets the mic pick up the
      // speaker's playback of the translated TTS reply. Google STT then
      // transcribes the original utterance AND its echoed playback,
      // producing transcripts like "How are you, how are you" within a
      // single final result.
      const stream = await getOptimizedUserMedia(type);

      // Set local stream before adding tracks
      setLocalStream(stream);

      // Wait for state to update
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Add tracks to peer connection
      stream.getTracks().forEach((track) => {
        console.log(`Adding ${track.kind} track to peer connection`);
        pc.addTrack(track, stream);
      });

      // Create and set local description
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: type === "video",
      });

      await pc.setLocalDescription(offer);

      // Send offer only after ICE gathering is complete or after a timeout
      await new Promise((resolve) => {
        const checkState = () => {
          if (pc.iceGatheringState === "complete") {
            resolve();
          } else {
            setTimeout(checkState, 500);
          }
        };
        // Set a timeout to resolve anyway after 3 seconds
        const timeout = setTimeout(() => resolve(), 3000);
        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState === "complete") {
            clearTimeout(timeout);
            resolve();
          }
        };
        checkState();
      });

      // Create complete caller info object.
      //
      // `callLanguage` is the language the user just picked in the modal.
      // Falling back to `currentLanguage` only covers callers that bypass the
      // picker. Either way it goes through normalizeVoiceLanguageCode, because
      // this value becomes the TTS target on the receiver's side — a text-only
      // language like Bhojpuri has no Google voice, so synthesis would retry
      // and stall the call for ~20s before failing.
      const callerInfo = {
        id: user.id,
        name: user.username,
        preferredLanguage: normalizeVoiceLanguageCode(callLanguage || currentLanguage),
        status: "online",
        avatar: user.username?.charAt(0).toUpperCase(),
      };

      console.log("Sending call with caller info:", callerInfo);
      console.log("Target socket ID:", targetUser.socketId);

      // Add socket connection check
      if (!socketManager.isSocketConnected()) {
        console.error("Socket not connected, cannot make call");
        alert("Network connection issue. Please refresh and try again.");
        endCall();
        return;
      }

      // Send the offer
      socketManager.emit("offer", {
        targetId: targetUser.socketId,
        offer: pc.localDescription,
        type,
        callerInfo,
      });

      // Confirmation that the offer reached the callee. Registered per call;
      // endCall() removes it, otherwise each outgoing call left another
      // anonymous handler alive for the lifetime of the tab.
      socketManager.off("callDelivered");
      socketManager.on("callDelivered", (data) => {
        console.log("Call delivered confirmation received:", data);
      });

      setActiveCallType(type === "audio" ? "audio" : "video");
      setIsCallActive(true);
    } catch (error) {
      console.error("Error in startCall:", error);
      handleCallError(error);
      endCall();
    }
  };

  // Answer call
  const answerCall = async () => {
    if (!incomingCall || !callInfo) return;

    try {
      // Lock in the caller's info for the duration of the call
      console.log("Answering call with caller info:", callInfo);

      // Clean up any leftover call state before wiring up this one.
      //
      // Critically: do NOT notify the peer, and do NOT reset call state.
      // `callInfo` is already set to the caller we are answering — a hangup
      // here goes straight to them and tears down the call we are accepting
      // (that is what was resetting their chosen call language), and clearing
      // it would leave us unable to notify them when we really do hang up.
      endCall({ restoreLanguage: false, notifyPeer: false, resetCallState: false });

      // Create new peer connection
      const pc = await setupWebRTC();

      // Store caller info as the selected user for the receiver.
      //
      // handleIncomingCall builds the payload as `{ offer, type, from, caller }`
      // — this read used `incomingCall.callerInfo`, which does not exist, so
      // the branch never ran and the answerer kept whatever contact was
      // previously selected as the translation target. `callInfo` holds the
      // same object and is already validated non-null at the top.
      const callerInfo = incomingCall.caller || callInfo;
      if (callerInfo) {
        console.log("Answering as peer:", callerInfo);
        setSelectedUser(callerInfo);
        selectedUserRef.current = callerInfo;
      }

      // Get local stream with user's camera and microphone
      const stream = await getOptimizedUserMedia(incomingCall.type);

      // Set local stream and connect to video element
      setLocalStream(stream);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }

      // Add all local tracks to peer connection for sending to caller
      stream.getTracks().forEach((track) => {
        console.log(`Adding ${track.kind} track to peer connection`);
        pc.addTrack(track, stream);
      });

      // Set remote description first (important!)
      await pc.setRemoteDescription(
        new RTCSessionDescription(incomingCall.offer)
      );

      // Create and set local description
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      // Send answer after ICE gathering is complete or after a timeout
      await new Promise((resolve) => {
        const checkState = () => {
          if (pc.iceGatheringState === "complete") {
            resolve();
          } else {
            setTimeout(checkState, 500);
          }
        };
        const timeout = setTimeout(() => resolve(), 3000);
        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState === "complete") {
            clearTimeout(timeout);
            resolve();
          }
        };
        checkState();
      });

      // Create receiver info to send with the answer.
      //
      // The answerer never sees the language picker, so this is whatever they
      // were last chatting in. Normalize it: a text-only language (Bhojpuri,
      // etc.) has no Google TTS voice, and shipping it here would make the
      // CALLER try to synthesise speech into it and stall.
      const receiverInfo = {
        id: user.id,
        name: user.username,
        preferredLanguage: normalizeVoiceLanguageCode(currentLanguage),
      };

      // Send answer to caller with receiver info
      socketManager.emit("answer", {
        targetId: incomingCall.from,
        answer: pc.localDescription,
        receiverInfo,
      });

      // Mirror the caller's call type — an answered voice call must not
      // render the video layout either.
      setActiveCallType(incomingCall.type === "audio" ? "audio" : "video");
      setIsCallActive(true);
      setIncomingCall(null);
    } catch (error) {
      console.error("Error in answerCall:", error);
      handleCallError(error);
      endCall();
    }
  };

  // End call.
  //
  // `restoreLanguage` exists because endCall doubles as a pre-flight cleanup
  // right before a NEW call starts. In that role it must not roll the language
  // back to `preCallLanguage` — that would undo the call language the user
  // just picked, seconds before the offer goes out.
  // `resetCallState: false` marks the pre-flight role — startCall/answerCall
  // clearing leftovers before wiring up a NEW call. In that role we must keep
  // `callInfo` (it is the peer we are about to talk to) and `preCallLanguage`
  // (the chat language to restore afterwards). Nulling them unconditionally
  // meant that by the time the user actually hung up there was no socketId
  // left to notify, so the far end never learned the call had ended.
  const endCall = ({
    restoreLanguage = true,
    notifyPeer = true,
    resetCallState = true,
  } = {}) => {
    console.log("Ending call");

    // Read peer/stream/pc from refs, not state: this function is invoked from
    // callbacks captured in renders where all of these were still null.
    const peer = callInfoRef.current;
    if (notifyPeer && peer?.socketId) {
      console.log("Notifying other participant about call end:", peer.socketId);
      socketManager.emit("callEnded", {
        targetId: peer.socketId,
        reason: "User hung up",
      });
    }

    // First clean up tracks
    const stream = localStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        console.log(`Stopping ${track.kind} track`);
        track.stop();
      });
      localStreamRef.current = null;
      setLocalStream(null);
    }

    // Clean up peer connection
    const pc = peerConnectionRef.current;
    if (pc) {
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.oniceconnectionstatechange = null;
      pc.onsignalingstatechange = null;
      pc.onicegatheringstatechange = null;
      pc.onnegotiationneeded = null;
      pc.onconnectionstatechange = null;

      pc.close();
      peerConnectionRef.current = null;
      setPeerConnection(null);
    }

    // Clean up call-scoped socket listeners. `callDelivered` is included
    // because startCall registers one anonymous handler per outgoing call.
    socketManager.off("offer");
    socketManager.off("answer");
    socketManager.off("iceCandidate");
    socketManager.off("callDelivered");

    // Reset video refs
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }

    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }

    setRemoteStream(null);
    setIsCallActive(false);
    isCallActiveRef.current = false;
    setActiveCallType(null);
    setIncomingCall(null);
    setIsMuted(false);
    setIsCameraOff(false);

    console.log("Call ended and resources cleaned up");

    if (resetCallState) {
      // Put the message-translation language back the way the user had it.
      if (restoreLanguage && preCallLanguageRef.current) {
        changeLanguage(preCallLanguageRef.current);
      }
      callInfoRef.current = null;
      setCallInfo(null);
      preCallLanguageRef.current = null;
      setPreCallLanguage(null);
    }
  };

  // Handle call errors
  const handleCallError = (error) => {
    if (error.name === "NotAllowedError") {
      alert("Please allow access to your camera and microphone to make calls.");
    } else if (error.name === "NotFoundError") {
      alert("No camera or microphone found. Please check your devices.");
    } else {
      alert(
        "Could not start call. Please check your camera/microphone permissions."
      );
    }
  };

  // Toggle mute
  const toggleMute = () => {
    if (localStream) {
      localStream.getAudioTracks().forEach((track) => {
        track.enabled = !track.enabled;
      });
      setIsMuted(!isMuted);
    }
  };

  // Toggle camera
  const toggleCamera = () => {
    if (localStream) {
      localStream.getVideoTracks().forEach((track) => {
        track.enabled = !track.enabled;
      });
      setIsCameraOff(!isCameraOff);
    }
  };

  // Select user
  const selectUser = (user) => {
    // Keep the ref in step synchronously — fetchUsers and the ICE handler read
    // it, and either can fire before React commits the state update.
    selectedUserRef.current = user;
    setSelectedUser(user);
    setSelectedRoom(null);
    setShowSidebar(false);
    saveChatState(user, null);
  };

  // Select room
  const selectRoom = (room) => {
    setSelectedRoom(room);
    setSelectedUser(null);
    setShowSidebar(false);
    saveChatState(null, room);
    socketManager.emit("joinRoom", room);
  };

  // Create room
  //
  // Rooms aren't a stored entity — GET /api/chat/rooms returns the distinct
  // `room` values across the user's messages, so a room starts existing the
  // moment the first message is sent to it. This used to POST to
  // /api/chat/room, a route the server never registered: the request 404'd,
  // the error was only console.logged, and the button silently did nothing.
  const createRoom = () => {
    const roomName = prompt("Enter room name:")?.trim();
    if (!roomName) return;

    if (rooms.includes(roomName)) {
      selectRoom(roomName);
      return;
    }

    // Show it immediately; fetchRooms() will confirm it once a message lands.
    setRooms((prev) => [...prev, roomName]);
    selectRoom(roomName);
  };

  // Format time
  const formatTime = (timestamp) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  // Add this effect to handle incoming calls
  useEffect(() => {
    if (!socket) return;

    // First, remove any existing listeners to prevent duplicates
    socketManager.off("incomingCall");
    socketManager.off("callEnded");

    const handleIncomingCall = (data) => {
      console.log("INCOMING CALL EVENT RECEIVED:", data);
      if (!data.caller) {
        console.error("Missing caller info in incoming call");
        return;
      }

      // Send confirmation of receipt back to server
      if (socket && data.from) {
        console.log("Sending receipt confirmation for call from:", data.from);
        socketManager.emit("incomingCallReceived", {
          from: data.from,
          receiverId: socket.id,
          timestamp: Date.now(),
        });
      }

      // Try to resume audio context if needed
      try {
        const audioContext = window.AudioContext || window.webkitAudioContext;
        if (audioContext && audioContext.state === "suspended") {
          console.log("Attempting to resume audio context for incoming call");
          audioContext.resume().then(() => {
            console.log("Audio context resumed for incoming call");
          });
        }
      } catch (err) {
        console.warn("Could not resume audio context:", err);
      }

      // Save current language
      setPreCallLanguage(currentLanguage);

      // Store complete caller info.
      //
      // The caller's language becomes OUR text-to-speech target, so normalize
      // it here too — never trust the far end to have sent a voice-capable
      // code. An older client, or one whose picker was bypassed, can still
      // announce a text-only language.
      const callerInfo = {
        id: data.caller.id,
        name: data.caller.name || "Unknown",
        socketId: data.from,
        preferredLanguage: normalizeVoiceLanguageCode(data.caller.preferredLanguage),
        status: "online",
        avatar: data.caller.avatar || data.caller.name?.charAt(0).toUpperCase(),
      };

      console.log("Setting caller info:", callerInfo);
      setCallInfo(callerInfo);

      // Update selected user with caller info
      setSelectedUser(callerInfo);

      // Set incoming call with complete info - force UI update
      const callData = {
        offer: data.offer,
        type: data.type,
        from: data.from,
        caller: callerInfo,
      };
      console.log("Setting incoming call data:", callData);
      setIncomingCall(null); // Clear first to ensure state change is detected
      setTimeout(() => setIncomingCall(callData), 50); // Set after a small delay
    };

    const handleCallEnded = () => {
      console.log("Peer ended the call — tearing down");
      // Full teardown, not just language restore. This handler used to only
      // call changeLanguage/setCallInfo(null), so when the OTHER side hung up
      // our tracks kept running, the peer connection stayed open and the call
      // UI stayed on screen until the ICE 'failed' backstop fired (15s+, or
      // never) — "cutting call on one side doesn't end it on the other".
      //
      // Via the ref (this effect's closure is stale by design), and with
      // notifyPeer:false — the hangup came FROM the peer; echoing it back is
      // pointless. endCall restores the language and clears callInfo itself.
      endCallRef.current?.({ notifyPeer: false });
    };

    // Register event handlers using named functions so they can be properly removed
    socketManager.on("incomingCall", handleIncomingCall);
    socketManager.on("callEnded", handleCallEnded);

    // No "connect" listener here on purpose. This effect used to re-register
    // the call handlers on every reconnect and then, in its cleanup, call
    // `socketManager.off("connect")` with no handler — which wipes *every*
    // connect listener, including the presence one that owns this component's
    // socket lifecycle. Since the effect re-runs whenever the language
    // changes, picking a language silently killed presence tracking.
    // socketManager.reregisterAllEventHandlers() already rebinds everything
    // on reconnect, so the re-registration was redundant anyway.

    return () => {
      socketManager.off("incomingCall", handleIncomingCall);
      socketManager.off("callEnded", handleCallEnded);
    };
  }, [socket, currentLanguage, preCallLanguage]);

  // Update socket connection status
  useEffect(() => {
    if (socket) {
      setLoadingMessage("Connecting to chat service...");
    }
  }, [socket]);

  if (!isAuthenticated || loading) {
    return <Loader message={loadingMessage} />;
  }

  return (
    <div
      className="flex h-screen transition-colors duration-300"
      style={{
        background: "var(--bg-chat)",
        color: "var(--text-primary)",
      }}
    >
      {/* Sidebar overlay for mobile */}
      {showSidebar && (
        <div
          className="fixed inset-0 bg-black bg-opacity-50 z-20 lg:hidden backdrop-blur-sm"
          onClick={() => setShowSidebar(false)}
          style={{ animation: "fadeIn 0.3s ease-out" }}
        ></div>
      )}

      <Header
        user={user}
        toggleSidebar={() => setShowSidebar(!showSidebar)}
        handleLanguageChange={changeLanguage}
      />

      <div className="flex w-full h-full pt-16">
        <ContactList
          users={users}
          rooms={rooms}
          selectedUser={selectedUser}
          selectedRoom={selectedRoom}
          selectUser={selectUser}
          selectRoom={selectRoom}
          createRoom={createRoom}
          showSidebar={showSidebar}
          currentUserId={user?._id}
          isConnected={isOnline}
          onUserAdded={handleUserAdded}
          onDeleteConversation={handleDeleteConversation}
        />

        <MessageSection
          selectedUser={selectedUser}
          selectedRoom={selectedRoom}
          messages={messages}
          message={message}
          setMessage={setMessage}
          sendMessage={sendMessage}
          handleFileChange={handleFileChange}
          isTyping={isTyping}
          user={user}
          startCall={requestCall}
          isCallActive={isCallActive}
          callType={activeCallType}
          localVideoRef={localVideoRef}
          remoteVideoRef={remoteVideoRef}
          toggleMute={toggleMute}
          toggleCamera={toggleCamera}
          endCall={endCall}
          isMuted={isMuted}
          isCameraOff={isCameraOff}
          incomingCall={incomingCall}
          answerCall={answerCall}
          setIncomingCall={setIncomingCall}
          formatTime={formatTime}
          localStream={localStream}
          remoteStream={remoteStream}
          socket={socket}
        />
      </div>

      <CallLanguageModal
        isOpen={!!pendingCall}
        callType={pendingCall?.type}
        contactName={selectedUser?.name || selectedUser?.username}
        defaultLanguage={
          isVoiceSupported(currentLanguage) ? currentLanguage : "en"
        }
        onCancel={() => setPendingCall(null)}
        onConfirm={confirmCallLanguage}
      />
    </div>
  );
};

export default Dashboard;
