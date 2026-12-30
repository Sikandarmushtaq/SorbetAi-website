import {
  getStoredToken,
  refreshAccessToken,
  clearStoredSession,
} from "../apiClient";

import { API_ORIGIN, requiredApiPath } from "../apiConfig";

export function connectNotificationSocket({
  userId,
  onBadge,
  onNotification,
  onStatus,
  onReconnect,
  onTyping,
  onMembershipAccessChanged,
  onAdsSyncUpdated,
  onSocialEvent,
}) {
  let socket = null;
  let stopped = false;
  let reconnectTimer = null;
  let pingTimer = null;
  let attempts = 0;
  let refreshedAfterRejection = false;
  let hasConnected = false;
  let terminal = false;

  const clearTimers = () => {
    clearTimeout(reconnectTimer);
    clearInterval(pingTimer);
  };

  const schedule = (minimum = 1000) => {
    if (stopped || terminal) return;

    clearTimeout(reconnectTimer);

    const delay = Math.max(minimum, Math.min(1000 * 2 ** attempts, 30000));

    attempts += 1;

    reconnectTimer = setTimeout(connect, delay + Math.random() * 500);
  };

  async function connect() {
    if (stopped || terminal) return;

    if (!navigator.onLine) {
      onStatus("offline");
      schedule();
      return;
    }

    let token = getStoredToken("access");

    if (!token) {
      try {
        token = await refreshAccessToken();
      } catch {
        schedule();
        return;
      }
    }

    if (stopped || terminal) return;

    if (!token) {
      onStatus("unauthenticated");
      return;
    }

    try {
      const path = requiredApiPath(
        process.env.REACT_APP_API_NOTIFICATIONS_WS_PATH,
        "REACT_APP_API_NOTIFICATIONS_WS_PATH",
      );

      const url = new URL(`${path}/${encodeURIComponent(userId)}`, API_ORIGIN);

      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";

      url.searchParams.set("token", token);

      onStatus("connecting");

      socket = new WebSocket(url.toString());

      const current = socket;

      current.onopen = () => {
        if (stopped || socket !== current) return;

        attempts = 0;

        onStatus("connected");
        onReconnect?.(hasConnected);
        hasConnected = true;

        clearInterval(pingTimer);

        pingTimer = setInterval(() => {
          if (current.readyState === WebSocket.OPEN) {
            current.send(JSON.stringify({ type: "ping" }));
          }
        }, 25000);
      };

      current.onmessage = (event) => {
        if (stopped || socket !== current) return;

        let message;

        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }

        if (message?.type === "membership_access_changed") {
          onMembershipAccessChanged?.(message);
          return;
        }
        if (message?.type === "conversation.typing") { onTyping?.(message); return; }
        if (message?.type === "advertising.insights.sync_updated") {
          onAdsSyncUpdated?.(message);
          return;
        }
        if (typeof message?.type === "string" && message.type.startsWith("social.")) {
          onSocialEvent?.(message);
          return;
        }
        if (!message || typeof message !== "object") return;
        if (message.type === "notification_badge_update") {
          refreshedAfterRejection = false;

          if (
            Number.isInteger(message.unread_count) &&
            message.unread_count >= 0
          ) {
            onBadge(message.unread_count);
          }
        }

        if (message.type === "new_notification" && message.notification?.id) {
          onNotification(message.notification);
        }
      };

      current.onerror = () => {
        if (!stopped) {
          onStatus("disconnected");
        }
      };

      current.onclose = async (event) => {
        clearInterval(pingTimer);

        if (stopped || socket !== current) return;

        socket = null;

        onStatus("disconnected");

        if (event.code === 4403) {
          terminal = true;
          onStatus("forbidden");
          return;
        }

        if (event.code === 4408) {
          terminal = true;
          onStatus("tab-limit");
          return;
        }

        if (event.code === 4401) {
          if (getStoredToken("access") !== token) {
            schedule();
            return;
          }

          if (refreshedAfterRejection) {
            terminal = true;
            onStatus("auth-rejected");
            return;
          }

          try {
            refreshedAfterRejection = true;

            const refreshed = await refreshAccessToken();

            if (stopped || terminal) return;

            if (!refreshed) {
              terminal = true;
              clearStoredSession();
              onStatus("unauthenticated");
              return;
            }

            schedule();
          } catch {
            refreshedAfterRejection = false;
            schedule(5000);
          }

          return;
        }

        schedule(event.code === 4429 ? 30000 : 1000);
      };
    } catch {
      onStatus("configuration-error");
    }
  }

  const handleOnline = () => {
    if (!stopped && !terminal && !socket) {
      attempts = 0;
      schedule();
    }
  };

  window.addEventListener("online", handleOnline);

  connect();

  return () => {
    stopped = true;

    clearTimers();

    window.removeEventListener("online", handleOnline);

    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      socket.close();
      socket = null;
    }
  };
}