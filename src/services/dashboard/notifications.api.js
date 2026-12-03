import { apiRequest } from '../apiClient';
import { requiredApiPath } from '../apiConfig';

const base = () =>
  requiredApiPath(
    process.env.REACT_APP_API_NOTIFICATIONS_PATH,
    'REACT_APP_API_NOTIFICATIONS_PATH'
  );

export const notificationsApi = {
  isConfigured: () =>
    Boolean(process.env.REACT_APP_API_NOTIFICATIONS_PATH),

  list: ({
    limit = 20,
    offset = 0,
    unread_only = false,
    signal,
  } = {}) =>
    apiRequest(
      `${base()}?${new URLSearchParams({
        limit: String(limit),
        offset: String(offset),
        unread_only: String(unread_only),
      })}`,
      {
        method: 'GET',
        requireSuccess: true,
        signal,
      }
    ),

  unreadCount: () =>
    apiRequest(`${base()}/unread-count`, {
      method: 'GET',
      requireSuccess: true,
    }),

  markRead: id =>
    apiRequest(
      `${base()}/${encodeURIComponent(id)}/read`,
      {
        method: 'PATCH',
        expectedStatus: 204,
        requireSuccess: false,
      }
    ),

  markAllRead: () =>
    apiRequest(`${base()}/read-all`, {
      method: 'PATCH',
      expectedStatus: 204,
      requireSuccess: false,
    }),
};