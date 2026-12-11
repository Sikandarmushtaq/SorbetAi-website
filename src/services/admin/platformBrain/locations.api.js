import { requiredPlatformPath } from './platform.api';

import { apiRequest } from './platform.api';

const LOCATIONS_PATH = requiredPlatformPath(process.env.REACT_APP_API_ADMIN_BRAIN_LOCATIONS_PATH, 'REACT_APP_API_ADMIN_BRAIN_LOCATIONS_PATH');

export const locationsApi = {
  isConfigured: () => true,

  request: ({
    method = 'GET',
    id,
    body,
    headers,
  } = {}) => {
    const path = id
      ? `${LOCATIONS_PATH}/${encodeURIComponent(String(id))}`
      : LOCATIONS_PATH;

    return apiRequest(path, {
      method,
      body,
      headers,
    });
  },
};
