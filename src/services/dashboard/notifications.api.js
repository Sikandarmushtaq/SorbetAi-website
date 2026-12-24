import { apiRequest } from "../apiClient";
import { requiredApiPath } from "../apiConfig";

const base = () =>
  requiredApiPath(
    process.env.REACT_APP_API_NOTIFICATIONS_PATH,
    "REACT_APP_API_NOTIFICATIONS_PATH",
  );

export const notificationsApi = {
  isConfigured: () => Boolean(process.env.REACT_APP_API_NOTIFICATIONS_PATH),

  list: ({ limit = 20, offset = 0, unread_only = false, scope = 'workspace', signal } = {}) =>
    apiRequest(
      `${base()}?${new URLSearchParams({
        scope,
        limit: String(limit),
        offset: String(offset),
        unread_only: String(unread_only),
      })}`,
      {
        method: "GET",
        requireSuccess: true,
        signal,
      },
    ),

  unreadCount: (scope = "workspace") =>
    apiRequest(`${base()}/unread-count?scope=${encodeURIComponent(scope)}`, {
      method: "GET",
      requireSuccess: true,
    }),

  markRead: (id, scope = "workspace") =>
    apiRequest(`${base()}/${encodeURIComponent(id)}/read?scope=${encodeURIComponent(scope)}`, {
      method: "PATCH",
      expectedStatus: 204,
      requireSuccess: false,
    }),

  markAllRead: (scope = "workspace") =>
    apiRequest(`${base()}/read-all?scope=${encodeURIComponent(scope)}`, {
      method: "PATCH",
      expectedStatus: 204,
      requireSuccess: false,
    }),
};