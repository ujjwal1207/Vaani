import React, { useEffect } from "react";

/**
 * Component to display local and remote video streams during calls.
 *
 * For voice calls (callType === 'audio') the streams carry no video tracks,
 * so the two <video> panels used to render as dead black boxes. They stay
 * mounted but hidden (Dashboard still writes srcObject into these refs) and
 * an avatar layout is shown instead.
 */
const VideoStreams = ({
  callType = "video",
  localVideoRef,
  remoteVideoRef,
  localStream,
  remoteStream,
  currentUser,
  remoteUser,
}) => {
  const isVoiceCall = callType === "audio";
  // Setup video streams when components receive new streams
  useEffect(() => {
    const setupVideo = async (ref, stream, isLocal) => {
      if (!ref.current || !stream) {
        console.log(
          `${isLocal ? "Local" : "Remote"} video ref or stream missing`
        );
        return;
      }

      try {
        // Reset video element
        ref.current.srcObject = null;

        // Set new stream
        ref.current.srcObject = stream;
        ref.current.muted = isLocal; // Only mute local video
        ref.current.playsInline = true;
        ref.current.autoplay = true;

        // Ensure video elements are properly sized
        ref.current.style.width = "100%";
        ref.current.style.height = "100%";
        ref.current.style.objectFit = "cover";

        // Play with auto-play fallback
        try {
          await ref.current.play();
        } catch (playError) {
          if (playError.name === "NotAllowedError") {
            console.log("Auto-play prevented, waiting for user interaction");
            const playOnClick = async () => {
              try {
                await ref.current.play();
                ref.current.removeEventListener("click", playOnClick);
              } catch (err) {
                console.error("Play on click failed:", err);
              }
            };
            ref.current.addEventListener("click", playOnClick);
          }
        }
      } catch (err) {
        console.error(
          `Error setting up ${isLocal ? "local" : "remote"} video:`,
          err
        );
      }
    };

    if (localStream && localVideoRef.current) {
      setupVideo(localVideoRef, localStream, true);
    }

    if (remoteStream && remoteVideoRef.current) {
      setupVideo(remoteVideoRef, remoteStream, false);
    }

    return () => {
      // Cleanup function
      const cleanupVideo = (ref) => {
        if (ref.current) {
          ref.current.srcObject = null;
          ref.current.removeAttribute("src");
          ref.current.load();
        }
      };
      cleanupVideo(localVideoRef);
      cleanupVideo(remoteVideoRef);
    };
  }, [localStream, remoteStream, localVideoRef, remoteVideoRef]);

  const remoteName = remoteUser?.name || "Remote participant";
  const localName = currentUser?.username || "You";

  return (
    <>
      {/* Remote Video (hidden shell on voice calls — the ref must stay mounted) */}
      <div
        className={`flex-1 relative rounded-2xl overflow-hidden transition-all duration-500 ${
          remoteStream ? "opacity-100" : "opacity-40"
        }`}
        style={isVoiceCall ? { display: "none" } : undefined}
      >
        <video
          ref={remoteVideoRef}
          playsInline
          autoPlay
          className="absolute inset-0 w-full h-full object-cover video-element"
          style={{ transform: "scaleX(-1)" }}
        />
        <div className="video-badge">
          <span className="video-dot remote"></span>
          <span>{remoteName}</span>
        </div>
      </div>

      {/* Local Video (hidden shell on voice calls) */}
      <div
        className="absolute top-4 right-4 w-48 h-36 bg-black/70 border border-white/10 rounded-xl overflow-hidden shadow-xl backdrop-blur"
        style={isVoiceCall ? { display: "none" } : undefined}
      >
        <video
          ref={localVideoRef}
          playsInline
          muted
          className="w-full h-full object-cover video-element"
          style={{ transform: "scaleX(-1)" }}
        />
        <div className="video-badge local">
          <span className="video-dot local"></span>
          <span>{localName}</span>
        </div>
      </div>

      {/* Voice-call layout: avatars instead of dead video panels */}
      {isVoiceCall && (
        <div className="flex-1 relative rounded-2xl overflow-hidden flex flex-col items-center justify-center gap-6 bg-gradient-to-b from-slate-900/60 to-slate-950/80">
          <div className="voice-avatar remote-avatar">
            {(remoteName[0] || "?").toUpperCase()}
            <span className="voice-pulse" />
          </div>
          <div className="text-center">
            <p className="text-slate-100 text-xl font-semibold tracking-wide">
              {remoteName}
            </p>
            <p className="text-slate-400 text-sm mt-1 uppercase tracking-widest">
              Voice call
            </p>
          </div>

          <div className="absolute bottom-4 right-4 flex items-center gap-2 px-3 py-2 rounded-full bg-slate-900/80 border border-white/10">
            <span className="voice-mini-avatar">
              {(localName[0] || "?").toUpperCase()}
            </span>
            <span className="text-slate-300 text-xs">{localName}</span>
          </div>
        </div>
      )}

      {/* Style for video elements */}
      <style>
        {`
          .video-element {
            -webkit-playsinline: 1;
            playsinline: 1;
            width: 100%;
            height: 100%;
            object-fit: cover;
          }

          .video-badge {
            position: absolute;
            left: 1rem;
            bottom: 1rem;
            display: inline-flex;
            align-items: center;
            gap: 0.5rem;
            padding: 0.4rem 0.9rem;
            border-radius: 9999px;
            background: rgba(15, 23, 42, 0.75);
            color: #E5E7EB;
            font-size: 0.75rem;
            letter-spacing: 0.02em;
            border: 1px solid rgba(148, 163, 184, 0.25);
            backdrop-filter: blur(6px);
          }

          .video-badge.local {
            left: 0.75rem;
            bottom: 0.75rem;
            background: rgba(15, 118, 110, 0.85);
            border-color: rgba(94, 234, 212, 0.3);
          }

          .video-dot {
            width: 8px;
            height: 8px;
            border-radius: 9999px;
            box-shadow: 0 0 10px rgba(94, 234, 212, 0.6);
          }

          .video-dot.remote {
            background: #60A5FA;
            box-shadow: 0 0 10px rgba(96, 165, 250, 0.6);
          }

          .video-dot.local {
            background: #22d3ee;
          }

          .voice-avatar {
            position: relative;
            width: 7rem;
            height: 7rem;
            border-radius: 9999px;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 2.5rem;
            font-weight: 700;
            color: #E0F2FE;
            background: linear-gradient(135deg, rgba(56, 189, 248, 0.25), rgba(79, 70, 229, 0.45));
            border: 1px solid rgba(148, 163, 184, 0.35);
          }

          .voice-pulse {
            position: absolute;
            inset: -8px;
            border-radius: 9999px;
            border: 2px solid rgba(96, 165, 250, 0.45);
            animation: voicePulse 2.2s ease-out infinite;
          }

          @keyframes voicePulse {
            0%   { transform: scale(0.95); opacity: 0.9; }
            70%  { transform: scale(1.18); opacity: 0; }
            100% { transform: scale(1.18); opacity: 0; }
          }

          .voice-mini-avatar {
            width: 1.75rem;
            height: 1.75rem;
            border-radius: 9999px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            font-size: 0.8rem;
            font-weight: 600;
            color: #ECFEFF;
            background: rgba(15, 118, 110, 0.85);
            border: 1px solid rgba(94, 234, 212, 0.3);
          }
        `}
      </style>
    </>
  );
};

export default VideoStreams;
