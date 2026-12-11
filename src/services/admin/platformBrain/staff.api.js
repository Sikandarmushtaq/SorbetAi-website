import { requiredPlatformPath } from './platform.api';

import { apiRequest } from './platform.api';

const STAFF_PATH = requiredPlatformPath(process.env.REACT_APP_API_ADMIN_BRAIN_STAFF_PATH, 'REACT_APP_API_ADMIN_BRAIN_STAFF_PATH');

export const staffApi = {
  isConfigured: () => true,

  request: ({
    method = 'GET',
    id,
    body,
    headers,
  } = {}) => {
    let path = STAFF_PATH;

    // PATCH and DELETE require staff ID
    if (id !== undefined && id !== null && id !== '') {
      path += `/${encodeURIComponent(String(id))}`;
    }

    return apiRequest(path, {
      method,
      body,
      headers,
    });
  },
};
