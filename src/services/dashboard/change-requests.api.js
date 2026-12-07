import { apiRequest } from '../apiClient';
import { requiredApiPath } from '../apiConfig';

const basePath = () =>
  requiredApiPath(
    process.env.REACT_APP_API_CHANGE_REQUESTS_PATH,
    'REACT_APP_API_CHANGE_REQUESTS_PATH'
  );

const detailPath = (id) => {
  if (!id) {
    throw new Error(
      'Change request ID is required.'
    );
  }

  return `${basePath()}/${encodeURIComponent(
    String(id)
  )}`;
};

export const changeRequestsApi = {
  list: ({
    status,
    kind,
    page = 1,
    page_size = 20,
  } = {}) => {
    const params = new URLSearchParams({
      page: String(page),
      page_size: String(page_size),
    });

    if (status) {
      params.set('status', status);
    }

    if (kind) {
      params.set('kind', kind);
    }

    return apiRequest(
      `${basePath()}?${params}`,
      {
        requireSuccess: true,
      }
    );
  },

  get: (id) =>
    apiRequest(detailPath(id), {
      requireSuccess: true,
    }),

  approve: (id) =>
    apiRequest(
      `${detailPath(id)}/approve`,
      {
        method: 'POST',
        requireSuccess: true,
      }
    ),

  reject: (id, note) =>
    apiRequest(
      `${detailPath(id)}/reject`,
      {
        method: 'POST',

        body: note?.trim()
          ? { note: note.trim() }
          : {},

        requireSuccess: true,
      }
    ),
};