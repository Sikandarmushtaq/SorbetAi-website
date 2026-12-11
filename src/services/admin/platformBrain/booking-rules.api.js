import { requiredPlatformPath } from './platform.api';

import { apiRequest } from './platform.api';

const BOOKING_RULES_PATH = requiredPlatformPath(process.env.REACT_APP_API_ADMIN_BRAIN_BOOKING_RULES_PATH, 'REACT_APP_API_ADMIN_BRAIN_BOOKING_RULES_PATH');

export const bookingRulesApi = {
  isConfigured: () => true,

  request: ({
    method = 'GET',
    body,
    headers,
  } = {}) => {
    return apiRequest(BOOKING_RULES_PATH, {
      method,
      body,
      headers,
    });
  },
};
