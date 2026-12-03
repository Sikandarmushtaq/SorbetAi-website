import { apiRequest } from '../apiClient';
import { requiredApiPath } from '../apiConfig';

const base = () =>
  requiredApiPath(
    process.env.REACT_APP_API_WEBSITE_CHAT_PATH,
    'REACT_APP_API_WEBSITE_CHAT_PATH'
  );

const path = (id, suffix = '') =>
  `${base()}${id ? `/${encodeURIComponent(id)}` : ''}${suffix}`;

const request = (method, id, suffix, body) =>
  apiRequest(path(id, suffix), {
    method,
    body,
    requireSuccess: true,
  });

export const websiteChatApi = {
  isConfigured: () =>
    Boolean(process.env.REACT_APP_API_WEBSITE_CHAT_PATH),

  list: () => request('GET'),

  create: body =>
    request('POST', null, '', body),

  get: id =>
    request('GET', id),

  update: (id, body) =>
    request('PATCH', id, '', body),

  embed: id =>
    request('GET', id, '/embed'),

  addDomain: (id, domain) =>
    request('POST', id, '/domains', { domain }),

  removeDomain: (id, domainId) =>
    request(
      'DELETE',
      id,
      `/domains/${encodeURIComponent(domainId)}`
    ),

  uploadIcon: (id, file) => {
    const body = new FormData();

    body.append('file', file);

    return request('POST', id, '/icon', body);
  },

  removeIcon: id =>
    request('DELETE', id, '/icon'),

  rotate: id =>
    request('POST', id, '/rotate-key'),

  disconnect: (id, version) =>
    request('POST', id, '/disconnect', {
      expected_version: version,
    }),

  conversations: endpointId => {
    const basePath = requiredApiPath(
      process.env.REACT_APP_API_WEBCHAT_CONVERSATIONS_PATH,
      'REACT_APP_API_WEBCHAT_CONVERSATIONS_PATH'
    );

    return apiRequest(
      `${basePath}?${new URLSearchParams({
        endpoint_id: endpointId,
      })}`,
      {
        requireSuccess: true,
      }
    );
  },
};