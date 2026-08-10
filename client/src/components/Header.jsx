import React, { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { LanguagePreferences } from "./LanguagePreferences";
import { useTranslation } from "../contexts/TranslationContext";
import { useAuth } from "../contexts/AuthContext";

// Dark mode hook
const useDarkMode = () => {
  const [isDark, setIsDark] = useState(() => {
    if (typeof window === "undefined") {
      return false;
    }

    const saved = window.localStorage.getItem("darkMode");
    const initial = saved ? JSON.parse(saved) : false;
    document.documentElement.setAttribute(
      "data-theme",
      initial ? "dark" : "light"
    );
    return initial;
  });

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    window.localStorage.setItem("darkMode", JSON.stringify(isDark));
    document.documentElement.setAttribute(
      "data-theme",
      isDark ? "dark" : "light"
    );
  }, [isDark]);

  return [isDark, setIsDark];
};

const Header = ({ user, toggleSidebar, handleLanguageChange }) => {
  const navigate = useNavigate();
  const { t, currentLanguage } = useTranslation();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [isDarkMode, setIsDarkMode] = useDarkMode();
  const menuRef = useRef(null);
  const { logout: endSession } = useAuth();

  const logout = () => {
    // Goes through AuthContext so the socket is closed and the context state
    // is reset. Just clearing localStorage left the socket connected — the
    // server still saw a live connection and kept broadcasting the user as
    // online to all their contacts.
    endSession();
    navigate("/login", { replace: true });
  };

  // Close menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setShowUserMenu(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <header
      className="fixed top-0 left-0 right-0 z-30 h-16 flex items-center justify-between px-4 transition-all duration-300"
      style={{ color: "var(--text-primary)" }}
    >
      <div className="flex items-center space-x-3">
        <button
          className="lg:hidden flex flex-col space-y-1.5 p-2 rounded-lg transition-all duration-200 active:scale-95"
          onClick={toggleSidebar}
          aria-label={t("toggleSidebar")}
          style={{
            background: "transparent",
            border: "1px solid transparent",
          }}
          onMouseEnter={(e) =>
            (e.currentTarget.style.background = "var(--button-surface-hover)")
          }
          onMouseLeave={(e) =>
            (e.currentTarget.style.background = "transparent")
          }
        >
          <span
            className="block w-6 h-0.5 rounded-full transition-all"
            style={{ backgroundColor: "var(--text-primary)" }}
          ></span>
          <span
            className="block w-6 h-0.5 rounded-full transition-all"
            style={{ backgroundColor: "var(--text-primary)" }}
          ></span>
          <span
            className="block w-6 h-0.5 rounded-full transition-all"
            style={{ backgroundColor: "var(--text-primary)" }}
          ></span>
        </button>

        {/* Logo and Brand */}
        <div className="flex items-center space-x-3">
          <div
            style={{
              width: "40px",
              height: "40px",
              background: "var(--surface-contrast)",
              backdropFilter: "blur(var(--panel-blur))",
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              border: "1px solid var(--border-strong)",
              transition: "all 0.3s ease",
            }}
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="var(--primary-hover)"
            >
              <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
              <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
            </svg>
          </div>
          <div className="flex items-center space-x-2">
            <h1
              className="text-xl font-bold tracking-wide"
              style={{ color: "var(--text-primary)" }}
            >
              Vaani
            </h1>
            <div
              className="text-xs px-2 py-0.5 rounded-full"
              style={{
                backgroundColor: "var(--surface-contrast)",
                color: "var(--primary-hover)",
                fontSize: "0.7rem",
              }}
            >
              Beta
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center space-x-3">
        {/* Dark Mode Toggle - Smooth Animation */}
        <button
          onClick={() => setIsDarkMode(!isDarkMode)}
          className="p-2.5 rounded-xl transition-all duration-300 hover:scale-105 relative overflow-hidden"
          style={{
            background: "var(--button-surface)",
            backdropFilter: "blur(var(--panel-blur))",
            border: "1px solid var(--button-border)",
            color: "var(--text-primary)",
          }}
          title={isDarkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
          onMouseEnter={(e) =>
            (e.currentTarget.style.background = "var(--button-surface-hover)")
          }
          onMouseLeave={(e) =>
            (e.currentTarget.style.background = "var(--button-surface)")
          }
        >
          {isDarkMode ? (
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="currentColor"
              className="transition-transform duration-300 hover:rotate-45"
            >
              <path d="M12 17.5c-3.03 0-5.5-2.47-5.5-5.5s2.47-5.5 5.5-5.5 5.5 2.47 5.5 5.5-2.47 5.5-5.5 5.5zM12 9c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3zm0-7l2.12 2.12 1.415-1.415L12 0 8.465 2.705l1.415 1.415L12 2zm0 20l-2.12-2.12-1.415 1.415L12 24l3.535-2.705-1.415-1.415L12 22zm10-10l-2.12-2.12-1.415 1.415L22 12l-2.705 3.535 1.415 1.415L22 12zM2 12l2.12 2.12 1.415-1.415L2 12l2.705-3.535-1.415-1.415L2 12z" />
            </svg>
          ) : (
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="currentColor"
              className="transition-transform duration-300 hover:rotate-12"
            >
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
          )}
        </button>

        <div className="flex-shrink-0">
          <LanguagePreferences
            selectedLanguage={currentLanguage}
            onLanguageChange={handleLanguageChange}
          />
        </div>

        {/* Desktop view */}
        <div className="hidden sm:flex items-center space-x-4">
          <div
            className="flex items-center space-x-3 px-3 py-2 rounded-xl transition-all cursor-pointer"
            style={{
              background: "var(--surface-muted)",
              backdropFilter: "blur(var(--panel-blur))",
              border: "1px solid var(--panel-border)",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = "var(--surface-contrast)";
              e.currentTarget.style.transform = "translateY(-1px)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = "var(--surface-muted)";
              e.currentTarget.style.transform = "translateY(0)";
            }}
          >
            <div
              className="w-9 h-9 rounded-full flex items-center justify-center text-lg font-bold"
              style={{
                background: "var(--surface-contrast)",
                border: "1px solid var(--border-strong)",
                color: "var(--text-primary)",
              }}
            >
              {user?.username?.[0]?.toUpperCase()}
            </div>
            <span
              className="font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              {user?.username}
            </span>
          </div>

          <button
            onClick={logout}
            className="px-3 py-1.5 rounded-full text-xs font-semibold transition-all duration-300 flex items-center space-x-1.5 active:scale-95"
            style={{
              background: "var(--button-danger-bg)",
              color: "white",
              border: "1px solid var(--button-danger-border)",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = "scale(1.05)";
              e.currentTarget.style.background = "var(--button-danger-hover)";
              e.currentTarget.style.border =
                "1px solid var(--button-danger-border)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = "scale(1)";
              e.currentTarget.style.background = "var(--button-danger-bg)";
              e.currentTarget.style.border =
                "1px solid var(--button-danger-border)";
            }}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-3.5 w-3.5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
              />
            </svg>
            <span>{t("logout")}</span>
          </button>
        </div>

        {/* Mobile view */}
        <div className="sm:hidden relative" ref={menuRef}>
          <button
            onClick={() => setShowUserMenu(!showUserMenu)}
            className="w-10 h-10 rounded-full flex items-center justify-center text-lg font-bold active:scale-95 transition-all"
            style={{
              background: "var(--button-surface)",
              color: "var(--text-primary)",
              border: "1px solid var(--button-border)",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = "scale(1.05)";
              e.currentTarget.style.background = "var(--button-surface-hover)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = "scale(1)";
              e.currentTarget.style.background = "var(--button-surface)";
            }}
          >
            {user?.username?.[0]?.toUpperCase()}
          </button>

          {/* Dropdown menu */}
          {showUserMenu && (
            <div
              className="absolute right-0 mt-3 w-56 rounded-2xl overflow-hidden"
              style={{
                animation: "scaleIn 0.2s ease-out",
                background: "var(--surface-card)",
                border: "1px solid var(--panel-border)",
                boxShadow: "var(--shadow-md)",
              }}
            >
              <div className="py-1">
                <div
                  className="px-4 py-3 border-b"
                  style={{
                    background: "var(--surface-muted)",
                    borderBottom: "1px solid var(--border-divider)",
                  }}
                >
                  <div className="flex items-center space-x-3">
                    <div
                      className="w-10 h-10 rounded-full flex items-center justify-center text-lg font-bold"
                      style={{
                        background: "var(--surface-contrast)",
                        border: "1px solid var(--border-strong)",
                        color: "var(--text-primary)",
                      }}
                    >
                      {user?.username?.[0]?.toUpperCase()}
                    </div>
                    <div>
                      <p
                        className="text-sm font-semibold"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {user?.username}
                      </p>
                      <p
                        className="text-xs"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Online
                      </p>
                    </div>
                  </div>
                </div>
                <button
                  onClick={logout}
                  className="w-full text-left px-4 py-3 text-sm flex items-center space-x-3 transition-colors font-medium"
                  style={{ color: "var(--danger-color)" }}
                  onMouseEnter={(e) =>
                    (e.currentTarget.style.background = "var(--danger-bg)")
                  }
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.background = "transparent")
                  }
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-5 w-5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                    />
                  </svg>
                  <span>{t("logout")}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

export default Header;
