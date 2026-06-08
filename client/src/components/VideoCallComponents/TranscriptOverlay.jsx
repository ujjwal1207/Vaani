import React from "react";

/**
 * Component to display transcripts during video calls
 */
const TranscriptOverlay = ({
  remoteTranscript,
  remoteUser,
}) => {
  if (!remoteTranscript) {
    return null;
  }

  return (
    <div className="absolute top-4 left-4 right-4 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 z-30">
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
