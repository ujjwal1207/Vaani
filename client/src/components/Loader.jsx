import React from "react";

const Loader = ({ message = "Loading..." }) => {
  return (
    <div
      className="fixed inset-0 flex flex-col items-center justify-center z-50"
      style={{
        background:
          "radial-gradient(circle at 30% 20%, rgba(79, 70, 229, 0.18) 0%, transparent 55%), radial-gradient(circle at 75% 80%, rgba(56, 189, 248, 0.12) 0%, transparent 55%), #07090F",
      }}
    >
      <div className="relative flex items-center justify-center">
        <div
          className="absolute w-24 h-24 rounded-full"
          style={{
            border: "1px solid rgba(99, 102, 241, 0.25)",
            animation: "loaderPulse 2.2s ease-out infinite",
          }}
        />
        <div
          className="absolute w-28 h-28 rounded-full"
          style={{
            border: "1px solid rgba(99, 102, 241, 0.15)",
            animation: "loaderPulse 2.2s ease-out 0.4s infinite",
          }}
        />

        <div
          className="w-20 h-20 rounded-2xl flex items-center justify-center relative z-10"
          style={{
            background:
              "linear-gradient(135deg, rgba(79, 70, 229, 0.25) 0%, rgba(56, 189, 248, 0.18) 100%)",
            border: "1px solid rgba(129, 140, 248, 0.45)",
            backdropFilter: "blur(18px)",
          }}
        >
          <span
            className="text-3xl font-bold tracking-tight"
            style={{ color: "#E0E7FF", letterSpacing: "-0.04em" }}
          >
            V
          </span>
        </div>
      </div>

      <p
        className="mt-10 text-sm font-medium tracking-wide"
        style={{
          color: "rgba(203, 213, 245, 0.85)",
          letterSpacing: "0.02em",
        }}
      >
        {message}
      </p>

      <div className="flex mt-4 space-x-1.5">
        <span
          className="w-1.5 h-1.5 rounded-full"
          style={{
            background: "rgba(129, 140, 248, 0.9)",
            animation: "loaderDot 1.4s ease-in-out infinite",
          }}
        />
        <span
          className="w-1.5 h-1.5 rounded-full"
          style={{
            background: "rgba(129, 140, 248, 0.9)",
            animation: "loaderDot 1.4s ease-in-out 0.2s infinite",
          }}
        />
        <span
          className="w-1.5 h-1.5 rounded-full"
          style={{
            background: "rgba(129, 140, 248, 0.9)",
            animation: "loaderDot 1.4s ease-in-out 0.4s infinite",
          }}
        />
      </div>

      <style>{`
        @keyframes loaderPulse {
          0% { transform: scale(0.85); opacity: 0.9; }
          70% { transform: scale(1.4); opacity: 0; }
          100% { transform: scale(1.4); opacity: 0; }
        }
        @keyframes loaderDot {
          0%, 80%, 100% { opacity: 0.25; transform: translateY(0); }
          40% { opacity: 1; transform: translateY(-4px); }
        }
      `}</style>
    </div>
  );
};

export default Loader;
