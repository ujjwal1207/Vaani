import React from "react";
import { useTranslation } from "../contexts/TranslationContext";
import useAudioProcessing from "../hooks/useAudioProcessing";
import VideoStreams from "./VideoCallComponents/VideoStreams";
import TranscriptOverlay from "./VideoCallComponents/TranscriptOverlay";
import TranslationOverlay from "./VideoCallComponents/TranslationOverlay";
import CallControls from "./VideoCallComponents/CallControls";

/**
 * VideoCall component to handle video calls with real-time translation
 */
const VideoCall = ({
  callType = "video",
  localStream,
  remoteStream,
  localVideoRef,
  remoteVideoRef,
  toggleMute,
  toggleCamera,
  endCall,
  isMuted,
  isCameraOff,
  socket,
  selectedUser,
  currentUser,
}) => {
  const { currentLanguage } = useTranslation();

  // Use our custom hook for audio processing and translation
  const { transcribedText, translatedText, localTranscript, remoteTranscript } =
    useAudioProcessing(
      localStream,
      remoteStream,
      socket,
      selectedUser,
      currentLanguage,
      currentUser
    );

  return (
    <div className="relative h-[calc(100vh-260px)] rounded-3xl p-4 overflow-hidden bg-gradient-to-br from-slate-900/90 via-slate-950/90 to-black flex flex-col border border-white/10">
      {/* Video streams (local and remote), or the voice-call layout */}
      <VideoStreams
        callType={callType}
        localVideoRef={localVideoRef}
        remoteVideoRef={remoteVideoRef}
        localStream={localStream}
        remoteStream={remoteStream}
        currentUser={currentUser}
        remoteUser={selectedUser}
      />

      {/* Transcript overlay showing real-time speech */}
      <TranscriptOverlay
        localTranscript={localTranscript}
        remoteTranscript={remoteTranscript}
        currentUser={currentUser}
        remoteUser={selectedUser}
      />

      {/* Translation overlay showing original and translated text */}
      <TranslationOverlay
        transcribedText={transcribedText}
        translatedText={translatedText}
        remoteUser={selectedUser}
        currentLanguage={currentLanguage}
      />

      {/* Call controls (mute, camera on video calls, end call) */}
      <CallControls
        callType={callType}
        toggleMute={toggleMute}
        toggleCamera={toggleCamera}
        endCall={endCall}
        isMuted={isMuted}
        isCameraOff={isCameraOff}
      />
    </div>
  );
};

export default VideoCall;
