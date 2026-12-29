import { apiRequest } from './apiClient';
import { requiredApiPath } from './apiConfig';
import { isWorkspaceId } from './workspaceScope';

// Owner phone verification base path (start, poll, manual assist) from .env
const base = () =>
  requiredApiPath(
    process.env.REACT_APP_API_PHONE_VERIFICATION_PATH,
    'REACT_APP_API_PHONE_VERIFICATION_PATH',
  );

// Existing superadmin users base path from .env (used for manual phone verify)
const adminUsersBase = () =>
  requiredApiPath(
    process.env.REACT_APP_API_ADMIN_USERS_PATH,
    'REACT_APP_API_ADMIN_USERS_PATH',
  );

// Superadmin phone verification assist queue base path from .env
const adminAssistBase = () =>
  requiredApiPath(
    process.env.REACT_APP_API_ADMIN_PHONE_VERIFICATION_PATH,
    'REACT_APP_API_ADMIN_PHONE_VERIFICATION_PATH',
  );

function id(value) {
  if (!isWorkspaceId(value)) throw new Error('Invalid verification ID.');
  return encodeURIComponent(value);
}

function withQuery(path, query = {}) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      params.set(key, String(value));
    }
  });
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export const phoneVerificationApi = {
  // Owner: start WhatsApp verification challenge
  start: (phone, signal) =>
    apiRequest(base(), {
      method: 'POST',
      body: phone ? { phone } : {},
      signal,
      requireSuccess: true,
    }),

  // Owner: poll verification challenge status
  status: (challenge, signal) =>
    apiRequest(`${base()}/${id(challenge)}`, {
      signal,
      requireSuccess: true,
    }),

  // Owner: submit manual verification assist request after technical WhatsApp failure
  assist: ({ reason, note, challenge_id }, signal) => {
    const body = { reason };
    if (note) body.note = note;
    if (challenge_id) body.challenge_id = challenge_id;
    return apiRequest(`${base()}/assist`, {
      method: 'POST',
      body,
      signal,
      requireSuccess: true,
    });
  },

  // Superadmin: verify owner phone manually (also marks open assist request done)
  adminVerify: (userId, body) =>
    apiRequest(`${adminUsersBase()}/${id(userId)}/phone/verify`, {
      method: 'POST',
      body,
      requireSuccess: true,
    }),

  // Superadmin: list manual phone verification assist requests
  adminAssistList: (query, signal) =>
    apiRequest(withQuery(`${adminAssistBase()}/assist-requests`, query), {
      signal,
      requireSuccess: true,
    }),

  // Superadmin: get single assist request detail
  adminAssistDetail: (requestId, signal) =>
    apiRequest(`${adminAssistBase()}/assist-requests/${id(requestId)}`, {
      signal,
      requireSuccess: true,
    }),

  // Superadmin: cancel an open assist request with optional admin_note
  adminAssistCancel: (requestId, admin_note) => {
    const body = { status: 'cancelled' };
    if (admin_note) body.admin_note = admin_note;
    return apiRequest(`${adminAssistBase()}/assist-requests/${id(requestId)}`, {
      method: 'PATCH',
      body,
      requireSuccess: true,
    });
  },
};
