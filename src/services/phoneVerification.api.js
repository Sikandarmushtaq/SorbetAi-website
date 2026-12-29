import { apiRequest } from './apiClient';
import { isWorkspaceId } from './workspaceScope';

const base = '/api/v1/auth/phone/verification';
function id(value) {
  if (!isWorkspaceId(value)) throw new Error('Invalid verification ID.');
  return encodeURIComponent(value);
}
export const phoneVerificationApi = {
  start: (phone, signal) => apiRequest(base, { method: 'POST', body: phone ? { phone } : {}, signal, requireSuccess: true }),
  status: (challenge, signal) => apiRequest(base + '/' + id(challenge), { signal, requireSuccess: true }),
  adminVerify: (userId, body) => apiRequest('/api/v1/admin/users/' + id(userId) + '/phone/verify', { method: 'POST', body, requireSuccess: true }),
};
