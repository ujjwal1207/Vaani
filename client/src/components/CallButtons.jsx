import React from "react";
import { PhoneIcon, VideoCameraIcon } from "@heroicons/react/24/solid";

const CallButtons = ({ onAudioCall, onVideoCall }) => {
  const handleAudioCall = () => {
    onAudioCall("audio");
  };

  const handleVideoCall = () => {
    onVideoCall("video");
  };

  return (
    <div className="flex items-center space-x-2">
      {/* Audio Call Button */}
      <button
        type="button"
        className="call-button group relative"
        onClick={handleAudioCall}
        title="Start audio call"
      >
        <PhoneIcon className="w-5 h-5 transition-transform group-hover:scale-110" />

        {/* Tooltip */}
        <div className="absolute -top-10 left-1/2 transform -translate-x-1/2 bg-gray-800 text-white text-xs py-1 px-2 rounded opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none whitespace-nowrap">
          Start audio call
        </div>
      </button>

      {/* Video Call Button */}
      <button
        type="button"
        className="call-button video group relative"
        onClick={handleVideoCall}
        title="Start video call"
      >
        <VideoCameraIcon className="w-5 h-5 transition-transform group-hover:scale-110" />

        {/* Tooltip */}
        <div className="absolute -top-10 left-1/2 transform -translate-x-1/2 bg-gray-800 text-white text-xs py-1 px-2 rounded opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none whitespace-nowrap">
          Start video call
        </div>
      </button>
    </div>
  );
};

export default CallButtons;
