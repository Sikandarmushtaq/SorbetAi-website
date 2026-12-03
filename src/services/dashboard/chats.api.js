import { apiRequest } from '../apiClient';
import { requiredApiPath } from '../apiConfig';

const base = () =>
  requiredApiPath(
    process.env.REACT_APP_API_CHATS_PATH,
    'REACT_APP_API_CHATS_PATH'
  );

const path = (id, suffix = '') =>
  `${base()}${
    id ? `/${encodeURIComponent(id)}` : ''
  }${suffix}`;

const withQuery = (url, params = {}) => {
  const query = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (
      value !== undefined &&
      value !== null &&
      value !== ''
    ) {
      query.set(key, String(value));
    }
  });

  return query.toString()
    ? `${url}?${query.toString()}`
    : url;
};

export const chatsApi = {
  isConfigured: () =>
    Boolean(process.env.REACT_APP_API_CHATS_PATH),

  list: ({ signal, ...params } = {}) =>
    apiRequest(withQuery(base(), params), {
      method: 'GET',
      requireSuccess: true,
      signal,
    }),

  get: (conversationId, signal) =>
    apiRequest(path(conversationId), {
      method: 'GET',
      requireSuccess: true,
      signal,
    }),

  messages: (
    conversationId,
    { signal, ...params } = {}
  ) =>
    apiRequest(
      withQuery(
        path(conversationId, '/messages'),
        {
          limit: 50,
          ...params,
        }
      ),
      {
        method: 'GET',
        requireSuccess: true,
        signal,
      }
    ),

  sendMessage: (
    conversationId,
    { client_message_id, text }
  ) =>
    apiRequest(
      path(conversationId, '/messages'),
      {
        method: 'POST',
        body: {
          client_message_id,
          text,
        },
        requireSuccess: true,
      }
    ),

  markRead: (conversationId, through_seq) =>
    apiRequest(
      path(conversationId, '/read'),
      {
        method: 'POST',
        body: { through_seq },
      }
    ),
};