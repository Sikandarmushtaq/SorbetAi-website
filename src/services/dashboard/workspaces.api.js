import { apiRequest } from '../apiClient';
import { CURRENT_WORKSPACE_PATH } from '../apiConfig';
import { WORKSPACE_DIRECTORY_PATH } from '../workspaceScope';

export const workspacesApi = {
  list: signal => apiRequest(WORKSPACE_DIRECTORY_PATH, { signal, requireSuccess: true }),
  create: (body, key) => apiRequest(WORKSPACE_DIRECTORY_PATH, {
    method: 'POST', body, headers: { 'Idempotency-Key': key }, requireSuccess: true,
  }),
  access: signal => apiRequest(CURRENT_WORKSPACE_PATH + "/access", { signal, requireSuccess: true }),
  current: signal => apiRequest(CURRENT_WORKSPACE_PATH, { signal, requireSuccess: true }),
  update: body => apiRequest(CURRENT_WORKSPACE_PATH, { method: 'PATCH', body, requireSuccess: true }),
};