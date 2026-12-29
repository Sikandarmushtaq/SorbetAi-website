import { apiRequest } from '../apiClient';
import { requiredApiPath } from '../apiConfig';
import { isWorkspaceId } from '../workspaceScope';

const users = () => requiredApiPath(process.env.REACT_APP_API_ADMIN_USERS_PATH, 'REACT_APP_API_ADMIN_USERS_PATH');
function base() {
  const path = users();
  if (!path.endsWith('/users')) throw new Error('Invalid admin users API path.');
  return path.slice(0, -'/users'.length) + '/workspaces';
}
function id(value) {
  if (!isWorkspaceId(value)) throw new Error('Invalid workspace or user ID.');
  return encodeURIComponent(value);
}
export const adminWorkspacesApi = {
  listForUser: (userId, signal) => apiRequest(users() + '/' + id(userId) + '/workspaces', { signal, requireSuccess: true }),
  get: (workspaceId, signal) => apiRequest(base() + '/' + id(workspaceId), { signal, requireSuccess: true }),
  campaignsFeature: (workspaceId, body) => apiRequest(base() + "/" + id(workspaceId) + "/campaigns-feature", { method: "PUT", body, requireSuccess: true }),
  advertising: (workspaceId, body) => apiRequest(base() + "/" + id(workspaceId) + "/advertising", { method: "PUT", body, requireSuccess: true }),
  status: (workspaceId, body) => apiRequest(base() + '/' + id(workspaceId) + '/status', { method: 'PATCH', body, expectedStatus: 200, requireSuccess: true }),
};