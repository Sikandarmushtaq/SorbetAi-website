import { requiredPlatformPath } from './platform.api';

import { apiRequest } from './platform.api';

const SETUP_PATH = requiredPlatformPath(process.env.REACT_APP_API_ADMIN_BRAIN_SETUP_PATH, 'REACT_APP_API_ADMIN_BRAIN_SETUP_PATH');

export const brainSetupApi = {
  isConfigured: () => true,

  request: ({
    method = 'GET',
    body,
    headers,
  } = {}) => {
    return apiRequest(SETUP_PATH, {
      method,
      body,
      headers,
    });
  }, /////gfjgjkfdghfjdhgjkfhdgjkfhdgjhfdjghfdjkghfdjkhg bvbfdgfdgfdgdfggfdgfdgfdgdfgfdgfdgfd 
};
