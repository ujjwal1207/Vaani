import React from "react";

const Loader = ({ message = "Loading..." }) => {
  return (
    <div
      className="fixed inset-0 flex flex-col items-center justify-center z-50"
      style={{
        background: "linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%)",
      }}
    >
      <div className="relative">
        {/* Outer circle */}
        <div
          className="w-20 h-20 border-4 rounded-full animate-ping opacity-75 absolute"
          style={{
            borderColor: "rgba(102, 126, 234, 0.3)",
          }}
        ></div>

        {/* Middle circle */}
        <div
          className="w-20 h-20 border-4 rounded-full animate-pulse absolute"
          style={{
            borderColor: "rgba(102, 126, 234, 0.5)",
          }}
        ></div>

        {/* Inner circle with logo */}
        <div className="w-20 h-20 bg-white rounded-full flex items-center justify-center shadow-xl relative z-10 animate-bounce">
          <span
            className="text-3xl font-bold"
            style={{
              background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
              WebkitBackgroundClip: "text",
              backgroundClip: "text",
              WebkitTextFillColor: "transparent",
            }}
          >
            V
          </span>
        </div>
      </div>

      {/* Loading text */}
      <div
        className="mt-8 bg-white px-6 py-3 rounded-full shadow-lg"
        style={{
          backdropFilter: "blur(10px)",
          border: "1px solid rgba(102, 126, 234, 0.1)",
        }}
      >
        <p
          className="font-medium"
          style={{
            background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
            WebkitBackgroundClip: "text",
            backgroundClip: "text",
            WebkitTextFillColor: "transparent",
          }}
        >
          {message}
        </p>
      </div>

      {/* Animated dots */}
      <div className="flex mt-4 space-x-2">
        <div
          className="w-3 h-3 rounded-full animate-bounce"
          style={{
            background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
          }}
        ></div>
        <div
          className="w-3 h-3 rounded-full animate-bounce delay-100"
          style={{
            background: "linear-gradient(135deg, #764ba2 0%, #667eea 100%)",
          }}
        ></div>
        <div
          className="w-3 h-3 rounded-full animate-bounce delay-200"
          style={{
            background: "linear-gradient(135deg, #f093fb 0%, #f5576c 100%)",
          }}
        ></div>
      </div>
    </div>
  );
};

export default Loader;
