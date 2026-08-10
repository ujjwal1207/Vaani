import React from "react";
import callSoundPlayer from "../../utils/callSounds";

/**
 * Component for video call control buttons
 */
const CallControls = ({
  callType = "video",
  toggleMute,
  toggleCamera,
  endCall,
  isMuted,
  isCameraOff,
}) => {
  const controls = [
    {
      key: "mute",
      label: isMuted ? "Unmute" : "Mute",
      active: isMuted,
      onClick: toggleMute,
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="h-6 w-6"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.6}
        >
          {isMuted ? (
            <>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 2.5a2.5 2.5 0 012.5 2.5v6a2.5 2.5 0 11-5 0v-6A2.5 2.5 0 0112 2.5z"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M19 11a7 7 0 01-14 0m7 7v2.5m0 0h-3m3 0h3"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M19 5L5 19"
              />
            </>
          ) : (
            <>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 2.5a2.5 2.5 0 012.5 2.5v6a2.5 2.5 0 11-5 0v-6A2.5 2.5 0 0112 2.5z"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M19 11a7 7 0 01-14 0m7 7v2.5m0 0h-3m3 0h3"
              />
            </>
          )}
        </svg>
      ),
    },
    {
      key: "camera",
      label: isCameraOff ? "Camera on" : "Camera off",
      active: isCameraOff,
      onClick: toggleCamera,
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="h-6 w-6"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.6}
        >
          {isCameraOff ? (
            <>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14m-4.268 2.268L5 18a2 2 0 01-2-2V8a2 2 0 012-2h1.586"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M4 4l16 16"
              />
            </>
          ) : (
            <>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
              />
            </>
          )}
        </svg>
      ),
    },
  ];

  // A voice call has no camera track — a camera toggle would silently do
  // nothing (getUserMedia was called with video: false).
  const visibleControls =
    callType === "audio"
      ? controls.filter((c) => c.key !== "camera")
      : controls;

  return (
    <div className="call-controls">
      {visibleControls.map((control) => (
        <button
          key={control.key}
          onClick={control.onClick}
          className={`call-control-button ${control.active ? "active" : ""}`}
          aria-label={control.label}
          data-active={control.active}
        >
          <span className="call-control-icon">{control.icon}</span>
          <span className="call-control-label">{control.label}</span>
        </button>
      ))}

      <button
        onClick={() => {
          callSoundPlayer.stopAll();
          callSoundPlayer.playDisconnect();
          endCall();
        }}
        className="call-control-button end"
        aria-label="End call"
      >
        <span className="call-control-icon">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-6 w-6"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.8}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M16 8l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2M5 3a2 2 0 00-2 2v1c0 8.284 6.716 15 15 15h1a2 2 0 002-2v-3.28a1 1 0 00-.684-.948l-4.493-1.498a1 1 0 00-1.21.502l-1.13 2.257a11.042 11.042 0 01-5.516-5.517l2.257-1.128a1 1 0 00.502-1.21L9.228 3.683A1 1 0 008.279 3H5z"
            />
          </svg>
        </span>
        <span className="call-control-label">End</span>
      </button>
    </div>
  );
};

export default CallControls;
