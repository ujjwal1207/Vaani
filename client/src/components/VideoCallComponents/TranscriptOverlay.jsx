import React from "react";

/**
 * Component to display transcripts during video calls
 */
const TranscriptOverlay = ({
  localTranscript,
  remoteTranscript,
  currentUser,
  remoteUser,
}) => {
  if (!localTranscript && !remoteTranscript) {
    return null;
  }

  return (
    <div className="absolute top-4 left-4 right-4 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 z-30">
      {localTranscript && (
        <div className="transcript-card">
          <div className="transcript-header">
            <span className="transcript-dot self"></span>
            <span>{currentUser?.username || "You"}</span>
          </div>
          <p>{localTranscript}</p>
        </div>
      )}

      {remoteTranscript && (
        <div className="transcript-card">
          <div className="transcript-header">
            <span className="transcript-dot remote"></span>
            <span>{remoteUser?.name || "Remote"}</span>
          </div>
          <p>{remoteTranscript}</p>
        </div>
      )}
    </div>
  );
};

export default TranscriptOverlay;
