import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useAuth } from "./AuthContext";



import { notificationsApi } from "../services/dashboard/notifications.api";

import { connectNotificationSocket } from "../services/dashboard/notificationSocket";

import { useDashboardToast } from "../components/dashboard/common/DashboardToastProvider";

const NotificationContext = createContext(null);

function invalidateGeneration(ref) {
  ref.current += 1;
}

function mergeRows(previous, incoming) {
  const map = new Map();

  previous.forEach((row) => map.set(row.id, row));

  incoming.forEach((row) => {
    map.set(row.id, {
      ...map.get(row.id),
      ...row,
    });
  });

  return [...map.values()].sort(
    (a, b) =>
      new Date(b.updated_at || b.created_at) -
      new Date(a.updated_at || a.created_at),
  );
}

export function NotificationProvider({ children }) {
  const { user } = useAuth();

  const toast = useDashboardToast();

  const userId = user?.id;
  const workspaceId = user?.current_workspace_id;
  const selectedRole = user?.workspace_role;
  const access = user?.current_workspace?.access_manifest;
  const canReadNotifications = access?.permissions?.includes("notifications:read") === true;
  const canMarkRead = access?.permissions?.includes("notifications:mark_read") === true;

  const [owner, setOwner] = useState(false);
  // AI Usage requires the explicit workspace membership role, not the platform role.
  const [usageRole, setUsageRole] = useState(null);
  const [usageRoleError, setUsageRoleError] = useState("");
  const [roleRevision, setRoleRevision] = useState(0);
  const reloadWorkspaceRole = useCallback(
    () => setRoleRevision((n) => n + 1),
    [],
  );

  const [roleLoading, setRoleLoading] = useState(true);

  const [notifications, setNotifications] = useState([]);

  const [unreadCount, setUnreadCount] = useState(0);

  const [status, setStatus] = useState("disconnected");

  const [loading, setLoading] = useState(false);

  const [error, setError] = useState("");

  const [revision, setRevision] = useState(0);

  const typingSubscribers = useRef(new Set());
  const subscribeTyping = useCallback(listener => {
    typingSubscribers.current.add(listener);
    return () => typingSubscribers.current.delete(listener);
  }, []);
  const version = useRef(0);
  const requestId = useRef(0);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;

      invalidateGeneration(requestId);
    };
  }, []);

  useEffect(() => {
    setOwner(false);
    setUsageRole(null);
    setUsageRoleError("");
    setRoleLoading(true);

    if (!userId) {
      setRoleLoading(false);

      return undefined;
    }

    const role = String(selectedRole || "").toLowerCase();
    setOwner(canReadNotifications);
    setUsageRole(role ? { userId, role } : null);
    if (!role) setUsageRoleError("Workspace membership role was not returned.");
    setRoleLoading(false);
    return () => {};
  }, [userId, workspaceId, selectedRole, roleRevision, canReadNotifications]);

  const reload = useCallback(async () => {
    if (!owner) return;

    const id = ++requestId.current;

    const before = version.current;

    setLoading(true);

    try {
      const data = await notificationsApi.list({
        limit: 20,
        offset: 0,
      });

      if (!mounted.current || id !== requestId.current) return;

      if (!Array.isArray(data.notifications)) {
        throw new Error("Unexpected notification response.");
      }

      if (before === version.current) {
        setNotifications(data.notifications);

        setUnreadCount(Number(data.unread_notifications_count) || 0);
      } else {
        setNotifications((old) =>
          mergeRows(data.notifications, old).slice(0, 20),
        );
      }

      setError("");
    } catch (e) {
      if (mounted.current && id === requestId.current) {
        setError(e.message);
      }
    } finally {
      if (mounted.current && id === requestId.current) {
        setLoading(false);
      }
    }
  }, [owner]);

  const refreshCount = useCallback(async () => {
    if (!owner) return;

    const before = version.current;

    try {
      const data = await notificationsApi.unreadCount();

      if (mounted.current && before === version.current) {
        setUnreadCount(Number(data.unread_notifications_count) || 0);
      }
    } catch (e) {
      if (mounted.current) {
        setError(e.message);
      }
    }
  }, [owner]);

  useEffect(() => {
    if (!userId || roleLoading) {
      return undefined;
    }

    reload();

    return connectNotificationSocket({
      userId,

      onStatus: setStatus,
      onTyping: event => typingSubscribers.current.forEach(listener => listener(event)),

      onBadge: () => {
        if (!owner) return;
        version.current++;

        refreshCount();

        setRevision((old) => old + 1);

        reload();
      },

      onNotification: (notification) => {
        if (!owner || notification.workspace_id !== workspaceId) return;
        version.current++;

        setNotifications((old) =>
          mergeRows(old, [
            {
              ...notification,
              updated_at: notification.updated_at || new Date().toISOString(),
            },
          ]).slice(0, 20),
        );

        setRevision((old) => old + 1);

        toast.info(
          notification.title || "New notification",
          notification.message || "",
        );
      },

      onReconnect: () => {
        reload();

        setRevision((old) => old + 1);
      },
    });
  }, [owner, userId, workspaceId, reload, refreshCount, toast, roleLoading]);

  useEffect(() => {
    if (!owner || status === "connected") {
      return undefined;
    }

    const update = () => {
      if (navigator.onLine && document.visibilityState === "visible") {
        refreshCount();
      }
    };

    update();

    const timer = setInterval(update, 30000);

    window.addEventListener("focus", update);

    window.addEventListener("online", update);

    return () => {
      clearInterval(timer);

      window.removeEventListener("focus", update);

      window.removeEventListener("online", update);
    };
  }, [owner, status, refreshCount]);

  const markRead = useCallback(
    async (id, scope = "workspace") => {
      if (scope === "workspace" && !canMarkRead) throw new Error("Marking workspace notifications read is not permitted.");
      await notificationsApi.markRead(id, scope);
      if (scope !== "workspace") return;

      version.current++;

      setNotifications((old) =>
        old.map((row) =>
          row.id === id
            ? {
                ...row,
                is_read: true,
              }
            : row,
        ),
      );

      setRevision((old) => old + 1);

      await refreshCount();
    },
    [refreshCount, canMarkRead],
  );

  const markAllRead = useCallback(async (scope = "workspace") => {
    if (scope === "workspace" && !canMarkRead) throw new Error("Marking workspace notifications read is not permitted.");
    await notificationsApi.markAllRead(scope);
    if (scope !== "workspace") return;

    version.current++;

    setNotifications((old) =>
      old.map((row) => ({
        ...row,
        is_read: true,
      })),
    );

    setUnreadCount(0);

    setRevision((old) => old + 1);

    await refreshCount();
  }, [refreshCount, canMarkRead]);

  const canViewAiUsage =
    usageRole?.userId === userId && access?.permissions?.includes("ai_usage:read") === true && !roleLoading;
  const value = useMemo(
    () => ({
      owner,
      canMarkRead,
      subscribeTyping,
      canViewAiUsage,
      usageRoleError,
      reloadWorkspaceRole,
      roleLoading,
      notifications,
      unreadCount,
      status,
      loading,
      error,
      revision,
      reload,
      markRead,
      markAllRead,
    }),
    [
      subscribeTyping,
      owner,
      canMarkRead,
      canViewAiUsage,
      usageRoleError,
      reloadWorkspaceRole,
      roleLoading,
      notifications,
      unreadCount,
      status,
      loading,
      error,
      revision,
      reload,
      markRead,
      markAllRead,
    ],
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const context = useContext(NotificationContext);

  if (!context) {
    throw new Error("NotificationProvider is missing.");
  }

  return context;
}