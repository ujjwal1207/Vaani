import React from "react";
import { useTranslation } from "../contexts/TranslationContext";

const ContactList = ({
  users,
  rooms,
  selectedUser,
  selectedRoom,
  selectUser,
  selectRoom,
  createRoom,
  showSidebar,
}) => {
  const { t } = useTranslation();

  const formatLastSeen = (lastSeen) => {
    if (!lastSeen) return "";

    const date = new Date(lastSeen);
    const now = new Date();
    const diffInMinutes = Math.floor((now - date) / (1000 * 60));

    if (diffInMinutes < 1) return t("justNow");
    if (diffInMinutes < 60) return `${diffInMinutes} ${t("minutesAgo")}`;
    if (diffInMinutes < 1440)
      return `${Math.floor(diffInMinutes / 60)} ${t("hoursAgo")}`;
    if (diffInMinutes < 10080)
      return `${Math.floor(diffInMinutes / 1440)} ${t("daysAgo")}`;
    return date.toLocaleDateString();
  };

  return (
    <aside
      className={`fixed lg:static w-80 h-full z-20 transform transition-transform duration-300 ease-in-out ${
        showSidebar ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
      }`}
      style={{
        background: "var(--sidebar-bg)",
        backdropFilter: "blur(var(--sidebar-blur))",
        borderRight: "1px solid var(--border-divider)",
      }}
    >
      <div className="flex flex-col h-full">
        <div
          className="p-4 border-b"
          style={{
            background: "var(--sidebar-header-bg)",
            borderBottom: "1px solid var(--border-divider)",
          }}
        >
          <div className="flex items-center justify-between">
            <h2
              className="text-lg font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              {t("contacts")}
            </h2>
            <button
              className="w-10 h-10 text-white rounded-xl flex items-center justify-center transition-all active:scale-95"
              onClick={createRoom}
              style={{
                background: "var(--button-surface)",
                border: "1px solid var(--button-border)",
                color: "var(--text-primary)",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background =
                  "var(--button-surface-hover)";
                e.currentTarget.style.border = "1px solid var(--border-strong)";
                e.currentTarget.style.transform = "scale(1.05)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = "var(--button-surface)";
                e.currentTarget.style.border = "1px solid var(--button-border)";
                e.currentTarget.style.transform = "scale(1)";
              }}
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
                  d="M12 4v16m8-8H4"
                />
              </svg>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          <div className="p-3">
            <div className="relative">
              <input
                type="text"
                placeholder={t("search")}
                className="contact-search-input w-full pl-10 pr-4 py-3 rounded-xl focus:outline-none transition-all"
                style={{
                  background: "var(--input-bg)",
                  border: "1px solid var(--input-border)",
                  color: "var(--text-primary)",
                  backdropFilter: "blur(var(--panel-blur))",
                }}
                onFocus={(e) => {
                  e.target.style.borderColor = "var(--input-border-focus)";
                  e.target.style.background = "var(--input-focus-bg)";
                }}
                onBlur={(e) => {
                  e.target.style.borderColor = "var(--input-border)";
                  e.target.style.background = "var(--input-bg)";
                }}
              />
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-5 w-5 absolute left-3 top-3.5 transition-colors"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                style={{ color: "var(--text-muted)" }}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </div>
          </div>

          <div className="px-2">
            <ul className="space-y-0.5">
              {users.map((user) => (
                <li
                  key={user.id}
                  className={`flex items-center p-4 rounded-xl cursor-pointer contact-card transition-all duration-300 ${
                    selectedUser?.id === user.id ? "active" : ""
                  }`}
                  onClick={() => selectUser(user)}
                >
                  <div className="relative">
                    <div className="contact-avatar">{user.avatar}</div>
                    {user.status === "online" && (
                      <div
                        className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 status-dot online"
                        style={{ borderColor: "var(--sidebar-bg)" }}
                      ></div>
                    )}
                  </div>
                  <div className="ml-4 flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <div
                        className="font-semibold truncate"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {user.name}
                      </div>
                      <div
                        className="text-xs flex-shrink-0 ml-2"
                        style={{ color: "var(--text-dim)" }}
                      >
                        {user.status === "online"
                          ? t("online")
                          : formatLastSeen(user.lastSeen)}
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-1 relative">
                        <span
                          className={`status-dot ${
                            user.status === "online" ? "online" : "offline"
                          }`}
                          title={
                            user.status === "online"
                              ? "Online"
                              : `Last seen ${formatLastSeen(user.lastSeen)}`
                          }
                        ></span>
                        <span
                          className="text-xs truncate"
                          style={{
                            color: "var(--text-muted)",
                            maxWidth: "180px",
                          }}
                        >
                          {user.lastMessage || "No messages yet"}
                        </span>
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="px-2 mt-4">
            <div
              className="px-3 py-2 text-sm font-semibold flex items-center space-x-2"
              style={{ color: "var(--text-muted)" }}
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
                  d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"
                />
              </svg>
              <span>{t("groups")}</span>
            </div>
            <ul className="space-y-0.5">
              {rooms.map((room) => (
                <li
                  key={room}
                  className={`flex items-center p-3 rounded-xl cursor-pointer transition-all duration-200 contact-card ${
                    selectedRoom === room ? "active" : ""
                  }`}
                  onClick={() => selectRoom(room)}
                >
                  <div
                    className="w-12 h-12 rounded-full text-white flex items-center justify-center text-lg font-semibold"
                    style={{
                      background:
                        "linear-gradient(135deg, rgba(56, 189, 248, 0.2) 0%, rgba(79, 70, 229, 0.35) 100%)",
                      border: "1px solid var(--border-strong)",
                    }}
                  >
                    G
                  </div>
                  <div className="ml-3 flex-1">
                    <div className="flex items-center justify-between">
                      <div
                        className="font-semibold"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {room}
                      </div>
                      <div
                        className="text-xs"
                        style={{ color: "var(--text-dim)" }}
                      >
                        {formatLastSeen(room.lastSeen)}
                      </div>
                    </div>
                    <div
                      className="text-sm"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {t("groupChat")}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </aside>
  );
};

export default ContactList;
