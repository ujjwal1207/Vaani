import React, { useRef, useEffect, useState } from "react";
import { useTranslation } from "../contexts/TranslationContext";
import CallButtons from "./CallButtons";
import VideoCall from "./VideoCall";
import TranslateButton from "./TranslateButton";
import MessageTranslateButton from "./MessageTranslateButton";
import { getMessageDisplayText, formatLanguageDirection } from "../utils/translationUtils";
import callSoundPlayer from "../utils/callSounds";

const MessageSection = ({
  selectedUser,
  selectedRoom,
  messages,
  message,
  setMessage,
  sendMessage,
  handleFileChange,
  isTyping,
  user,
  startCall,
  isCallActive,
  callType,
  localVideoRef,
  remoteVideoRef,
  toggleMute,
  toggleCamera,
  endCall,
  isMuted,
  isCameraOff,
  incomingCall,
  answerCall,
  setIncomingCall,
  formatTime,
  localStream,
  remoteStream,
  socket,
}) => {
  const { t, currentLanguage } = useTranslation();
  const fileInputRef = useRef(null);
  const messageInputRef = useRef(null);
  const messagesEndRef = useRef(null);
  
  // State for managing translated messages
  const [translatedMessages, setTranslatedMessages] = useState(new Map());

  // Update scroll to bottom function to be instant
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "instant" });
  };

  // Add useEffect for auto-scrolling
  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping]); // Scroll when messages change or typing status changes

  // Add scroll to bottom on component mount
  useEffect(() => {
    scrollToBottom();
  }, []);

  // Clear translated messages when language changes
  useEffect(() => {
    setTranslatedMessages(new Map());
  }, [currentLanguage]);

  // Handle bulk translation completion.
  //
  // Functional updates: both handlers used to seed a new Map from the
  // `translatedMessages` captured in their render, so two translations
  // resolving in the same tick clobbered each other and one message silently
  // snapped back to its original text.
  const handleTranslationComplete = (translations) => {
    setTranslatedMessages((prev) => {
      const next = new Map(prev);
      translations.forEach(({ messageId, translation, error }) => {
        if (translation && !error) {
          next.set(messageId, translation);
        }
      });
      return next;
    });
  };

  // Handle individual message translation update
  const handleMessageTranslationUpdate = (updatedMessage) => {
    const preferredLanguage = user?.preferredLanguage || 'en';

    setTranslatedMessages((prev) => {
      if (!updatedMessage.translations?.[preferredLanguage]) return prev;
      const next = new Map(prev);
      next.set(updatedMessage._id, updatedMessage.translations[preferredLanguage]);
      return next;
    });
  };

  // Add useEffect hook for playing ringtone
  useEffect(() => {
    // Play ringtone when an incoming call is detected
    if (incomingCall) {
      console.log("Incoming call detected in MessageSection, playing ringtone");

      // Autoplay fallback: if the browser blocked the ringtone, retry on the
      // first user gesture. Declared in effect scope (not inside the timeout)
      // so the cleanup can actually remove them — previously the three
      // `{once:true}` listeners stayed armed for 5s after the call was
      // answered, so any click restarted the 25-second ringtone OVER the live
      // call.
      const handleUserInteraction = () => {
        try {
          callSoundPlayer.playRingtone();
        } catch (err) {
          console.error("Error playing ringtone after user interaction:", err);
        }
      };
      const gestures = ["click", "touchstart", "keydown"];
      let unarmTimeout;

      // Play the ringtone with a slight delay to ensure component is mounted
      const ringtoneTimeout = setTimeout(() => {
        try {
          callSoundPlayer.playRingtone();
          console.log("Ringtone started in MessageSection");

          gestures.forEach((g) =>
            document.addEventListener(g, handleUserInteraction, { once: true })
          );

          // Stop listening after a reasonable time
          unarmTimeout = setTimeout(() => {
            gestures.forEach((g) =>
              document.removeEventListener(g, handleUserInteraction)
            );
          }, 5000);
        } catch (err) {
          console.error("Error playing ringtone from MessageSection:", err);
        }
      }, 100);

      // Clean up function — runs the moment the call is answered or declined.
      return () => {
        clearTimeout(ringtoneTimeout);
        clearTimeout(unarmTimeout);
        gestures.forEach((g) =>
          document.removeEventListener(g, handleUserInteraction)
        );
        callSoundPlayer.stopAll();
      };
    } else {
      // Stop ringtone when incoming call is dismissed
      callSoundPlayer.stopAll();
    }
  }, [incomingCall]);

  const handleKeyPress = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const hasActiveConversation = Boolean(selectedUser || selectedRoom);
  const preferredLanguage = currentLanguage || "en";
  const conversationTitle = selectedUser?.name || selectedRoom || t("chat");
  const conversationStatus = selectedUser
    ? selectedUser.status === "online"
      ? t("online") || "Online"
      : t("offline") || "Offline"
    : t("selectAContact") || "Select a contact to get started";



  return (
    <main
      className="flex-1 flex flex-col h-full overflow-hidden"
      style={{ background: "transparent" }}
    >
      <div className="relative flex-1 flex flex-col h-full">
        {/* Always show conversation header when there's an active conversation */}
        {hasActiveConversation && (
          <div className="px-6 pt-6 flex-shrink-0">
            <div
              className="conversation-header flex items-center justify-between rounded-3xl px-6 py-4"
              style={{
                background: "var(--surface-card)",
                border: "1px solid var(--panel-border)",
                backdropFilter: "blur(var(--panel-blur)",
              }}
            >
              <div className="flex items-center space-x-4">
                {selectedUser ? (
                  <div className="relative">
                    <div
                      className="w-12 h-12 rounded-full text-white flex items-center justify-center text-lg font-semibold"
                      style={{
                        background:
                          "linear-gradient(135deg, rgba(79, 70, 229, 0.28) 0%, rgba(56, 189, 248, 0.24) 100%)",
                        border: "1px solid rgba(99, 102, 241, 0.45)",
                      }}
                    >
                      {selectedUser.avatar || selectedUser.name?.charAt(0)?.toUpperCase()}
                    </div>
                    {selectedUser.status === "online" && (
                      <span className="status-dot online absolute -bottom-1 -right-1 border-2 border-white/80"></span>
                    )}
                  </div>
                ) : (
                  <div className="w-12 h-12 rounded-full bg-white/10 border border-white/10 flex items-center justify-center text-white/70">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-6 w-6"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1.5}
                        d="M12 11c1.656 0 3-1.567 3-3.5S13.656 4 12 4 9 5.567 9 7.5 10.344 11 12 11zm0 2c-2.685 0-8 1.343-8 4v1.5A1.5 1.5 0 005.5 20h13a1.5 1.5 0 001.5-1.5V17c0-2.657-5.315-4-8-4z"
                      />
                    </svg>
                  </div>
                )}
                <div>
                  <h2
                    className="text-xl font-semibold"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {conversationTitle}
                  </h2>
                  <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                    {conversationStatus}
                  </p>
                </div>
              </div>

              {selectedUser && !isCallActive && (
                <div className="flex items-center space-x-3">
                  <TranslateButton
                    messages={messages}
                    onTranslationComplete={handleTranslationComplete}
                    currentUserId={user?._id}
                    preferredLanguage={preferredLanguage}
                  />
                  <CallButtons
                    onAudioCall={() => startCall("audio")}
                    onVideoCall={() => startCall("video")}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        <div className={`flex-1 flex flex-col gap-4 min-h-0 ${hasActiveConversation ? 'px-6 pb-6' : 'p-6'}`}>
          {isCallActive && (
            <div
              className="rounded-3xl overflow-hidden animate-fadeIn flex-shrink-0"
              style={{
                border: "1px solid var(--panel-border)",
                background: "var(--call-surface-bg)",
              }}
            >
              <VideoCall
                callType={callType}
                localStream={localStream}
                remoteStream={remoteStream}
                localVideoRef={localVideoRef}
                remoteVideoRef={remoteVideoRef}
                toggleMute={toggleMute}
                toggleCamera={toggleCamera}
                endCall={endCall}
                isMuted={isMuted}
                isCameraOff={isCameraOff}
                socket={socket}
                selectedUser={selectedUser}
                currentUser={user}
              />
            </div>
          )}

          {hasActiveConversation ? (
            <div className="message-container">
              <div
                className="message-content-area flex-1 flex flex-col overflow-hidden rounded-3xl"
                style={{
                  border: "1px solid var(--panel-border)",
                  background: "var(--panel-bg)",
                  backdropFilter: "blur(var(--panel-blur))",
                }}
              >
                <div className="chat-feed px-6 py-6 space-y-5">
                  {messages.length === 0 && (
                    <div
                      className="text-center py-10 text-sm"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {t("noMessagesYet") || "No messages yet"}
                    </div>
                  )}

                  {messages.map((msg, index) => {
                    const isCurrentUser =
                      msg.sender?._id === user._id || msg.sender === user._id;
                    // Use utility function to get message display text
                    const messageDisplay = getMessageDisplayText(msg, preferredLanguage, translatedMessages);
                    const { displayText, originalContent, showOriginal } = messageDisplay;
                    const senderName = isCurrentUser
                      ? t("you")
                      : msg.sender?.username || t("unknown");
                    const messageStatus = msg.status || "";
                    const isSeen = ["seen", "read", "delivered"].includes(
                      String(messageStatus).toLowerCase()
                    );

                    return (
                      <div
                        key={msg._id || index}
                        className={`flex ${
                          isCurrentUser ? "justify-end" : "justify-start"
                        } animate-slideUp`}
                      >
                        <div
                          className={`message-bubble ${
                            isCurrentUser ? "sent" : "received"
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span
                              className="message-sender"
                              style={{
                                color: isCurrentUser
                                  ? "rgba(255,255,255,0.85)"
                                  : "var(--text-secondary)",
                              }}
                            >
                              {senderName}
                            </span>
                          </div>

                          <div className="message-text">{displayText}</div>

                          {showOriginal && (
                            <div className="message-original">
                              <span className="language-chip">
                                {formatLanguageDirection(msg.originalLanguage, preferredLanguage)}
                              </span>
                              <span>{originalContent}</span>
                            </div>
                          )}

                          <div className="message-meta">
                            <div className="flex items-center gap-2">
                              <span className="message-timestamp">
                                {formatTime(msg.timestamp)}
                              </span>
                              <MessageTranslateButton
                                message={msg}
                                onTranslationUpdate={handleMessageTranslationUpdate}
                                preferredLanguage={preferredLanguage}
                                isOwnMessage={isCurrentUser}
                                isTranslated={translatedMessages.has(msg._id)}
                                size="small"
                              />
                            </div>
                            {isCurrentUser && (
                              <span
                                className={`message-status ${
                                  isSeen ? "seen" : "sent"
                                }`}
                              >
                                <svg
                                  xmlns="http://www.w3.org/2000/svg"
                                  className="h-4 w-4"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                  strokeWidth={2}
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M5 13l4 4L19 7"
                                  />
                                </svg>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {isTyping && selectedUser && (
                    <div className="flex items-center space-x-2">
                      <div className="typing-indicator">
                        <div className="typing-dot"></div>
                        <div className="typing-dot"></div>
                        <div className="typing-dot"></div>
                      </div>
                      <span
                        className="text-xs"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {selectedUser.name} {t("isTyping") || "is typing…"}
                      </span>
                    </div>
                  )}

                  <div ref={messagesEndRef}></div>
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage();
                }}
                className="message-input-container flex-shrink-0"
              >
                <label
                  htmlFor="file-input"
                  className="input-action-button"
                  title={t("attachFile") || "Attach file"}
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-5 w-5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={1.8}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M21 12.79V17a4 4 0 01-4 4H7a4 4 0 01-4-4v-6a6 6 0 0112 0v5a2 2 0 11-4 0V11"
                    />
                  </svg>
                  <input
                    type="file"
                    id="file-input"
                    className="hidden"
                    onChange={handleFileChange}
                    ref={fileInputRef}
                  />
                </label>

                <input
                  type="text"
                  className="flex-1 bg-transparent border-none focus:outline-none text-base"
                  style={{ color: "var(--text-primary)" }}
                  placeholder={t("typeMessage") || "Type a message"}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  onKeyPress={handleKeyPress}
                  ref={messageInputRef}
                  aria-label={t("typeMessage") || "Type a message"}
                />

                <button
                  type="submit"
                  className="send-button"
                  aria-label={t("sendMessage") || "Send message"}
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-5 w-5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.8}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M5 12l14-7-4 7 4 7-14-7z"
                    />
                  </svg>
                </button>
              </form>
            </div>
          ) : (
            <ConversationEmptyState t={t} />
          )}
        </div>

        {incomingCall && (
          <div className="absolute inset-x-0 top-20 flex justify-center z-50">
            <div className="w-80 rounded-3xl border border-white/10 bg-black/80 backdrop-blur-xl p-6 shadow-2xl">
              <div className="flex flex-col items-center space-y-4">
                <div className="w-16 h-16 rounded-full bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center">
                  {incomingCall.caller?.avatar || (
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-8 w-8 text-emerald-300"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={1.6}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"
                      />
                    </svg>
                  )}
                </div>
                <div className="text-center space-y-1">
                  <p className="text-lg font-semibold text-white">
                    {t("incomingCall")}
                  </p>
                  <p
                    className="text-sm"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {incomingCall.caller?.name || t("unknown")}
                  </p>
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {t("language")}:{" "}
                    {incomingCall.caller?.preferredLanguage || t("unknown")}
                  </p>
                </div>
                <div className="flex w-full justify-between space-x-3">
                  <button
                    onClick={() => {
                      callSoundPlayer.stopAll();
                      setTimeout(() => {
                        callSoundPlayer.stopAll();
                        callSoundPlayer.playAnswer();
                      }, 100);
                      document.dispatchEvent(
                        new CustomEvent("vani-stop-all-sounds")
                      );
                      answerCall();
                    }}
                    className="flex-1 flex items-center justify-center gap-2 rounded-2xl bg-emerald-500/90 text-white py-2.5 transition-transform hover:scale-[1.02] hover:bg-emerald-500"
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-5 w-5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={1.8}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"
                      />
                    </svg>
                    <span>{t("answer")}</span>
                  </button>
                  <button
                    onClick={() => {
                      callSoundPlayer.stopAll();
                      callSoundPlayer.playDisconnect();
                      setIncomingCall(null);
                    }}
                    className="flex-1 flex items-center justify-center gap-2 rounded-2xl bg-red-500/90 text-white py-2.5 transition-transform hover:scale-[1.02] hover:bg-red-500"
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-5 w-5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={1.8}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M6 18L18 6M6 6l12 12"
                      />
                    </svg>
                    <span>{t("decline")}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
};

export default MessageSection;

const ConversationEmptyState = ({ t }) => (
  <div className="flex-1 flex flex-col items-center justify-center rounded-3xl border border-white/5 bg-white/5/70 backdrop-blur-xl shadow-inner px-10 text-center space-y-6 animate-fadeIn">
    <div className="w-20 h-20 rounded-full bg-white/10 border border-white/10 flex items-center justify-center text-white/80">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        className="h-10 w-10"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.4}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M8 10h.01M12 10h.01M16 10h.01M9 16h6a2 2 0 002-2V6a2 2 0 00-2-2H9a2 2 0 00-2 2v8a2 2 0 002 2zm-3 4h12"
        />
      </svg>
    </div>
    <div className="space-y-3">
      <h3
        className="text-lg font-semibold"
        style={{ color: "var(--text-primary)" }}
      >
        {t("welcomeToVaani") || "Welcome to Vaani"}
      </h3>
      <p className="text-sm leading-6" style={{ color: "var(--text-muted)" }}>
        {t("selectContactHint") ||
          "👈 Select a contact from the sidebar to start chatting"}
      </p>
      <div className="mt-4 p-4 rounded-xl bg-white/5 border border-white/10">
        <p className="text-xs leading-5" style={{ color: "var(--text-muted)" }}>
          Once you select a contact, you'll see:
          <br />• Translation tools for multilingual chat
          <br />• Voice and video call buttons
          <br />• Message history and typing indicators
        </p>
      </div>
    </div>
  </div>
);
