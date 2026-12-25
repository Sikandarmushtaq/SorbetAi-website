import { apiRequest, getCurrentWorkspace } from '../apiClient';
import { requiredApiPath } from '../apiConfig';

export const validUuid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ''));
const uuid = value => {
  if (!validUuid(value)) throw new Error('Invalid resource ID.');
  return encodeURIComponent(value);
};
export const terminalSocialAttempt = status => ['completed', 'failed', 'cancelled', 'expired', 'reauthorization_required'].includes(status);
const bases = {
  messenger: [process.env.REACT_APP_API_MESSENGER_CONNECTION_PATH, 'REACT_APP_API_MESSENGER_CONNECTION_PATH'],
  instagram: [process.env.REACT_APP_API_INSTAGRAM_CONNECTION_PATH, 'REACT_APP_API_INSTAGRAM_CONNECTION_PATH'],
};
export async function resolveSocialWorkspace() {
  const result = await getCurrentWorkspace();
  const workspace = result?.workspace || result;
  if (!validUuid(workspace?.id)) throw new Error('Current workspace is unavailable.');
  return workspace.id;
}
export const workspaceHeaders = workspaceId => ({ 'X-Workspace-Id': uuid(workspaceId) });
export const socialChannel = (data, type) => data?.channels?.find(item => item.channel_type === type) || null;
export function socialConnected(channel) {
  return (channel?.endpoints || []).some(item => item.status === 'active' && (channel.connections || []).some(conn => conn.id === item.connection_id && conn.status === 'connected'));
}
export function socialError(error) {
  if (error?.errors?.some(item => item?.message === 'shared_grant_unsupported') || error?.code === 'shared_grant_unsupported')
    return 'This account shares a Meta authorization grant. Reauthorize with a separate grant; existing connections remain unchanged.';
  const messages = {
    CHANNEL_503_UNAVAILABLE: 'Channel onboarding is not enabled or configured yet.',
    CHANNEL_409_LIMIT_REACHED: 'No connection slot is available for this channel.',
    CHANNEL_410_ATTEMPT_EXPIRED: 'This setup has expired or is no longer open. Refresh before starting again.',
    CHANNEL_409_ASSET_UNAVAILABLE: 'This account is no longer eligible. Refresh the account list.',
    CHANNEL_404: 'This resource is not available in your workspace.',
  };
  return messages[error?.code] || error?.message || 'The request could not be completed.';
}
export function makeSocialOnboardingApi(type, workspaceId) {
  if (!bases[type]) throw new Error('Unsupported social channel.');
  const call = (attemptId, suffix = '', method = 'GET', body, signal, query) => {
    const base = requiredApiPath(...bases[type]);
    const params = new URLSearchParams(query || {});
    const path = `${base}/attempts${attemptId ? `/${uuid(attemptId)}` : ''}${suffix}${params.toString() ? `?${params}` : ''}`;
    return apiRequest(path, { method, body, signal, headers: workspaceHeaders(workspaceId), requireSuccess: true });
  };
  return {
    create: (targetId) => call(null, '', 'POST', targetId ? { kind: 'reauthorize', target_connection_id: uuid(targetId) } : { kind: 'new' }),
    complete: (attemptId, nonce, code) => {
      if (type !== 'messenger' || !nonce || !code) throw new Error('Messenger authorization is incomplete.');
      return call(attemptId, '/complete', 'POST', { nonce, code });
    },
    get: (attemptId, signal) => call(attemptId, '', 'GET', undefined, signal),
    listActive: (cursor, signal) => call(null, '', 'GET', undefined, signal, { status: 'active', ...(cursor ? { cursor } : {}) }),
    assets: (attemptId, signal) => call(attemptId, '/assets', 'GET', undefined, signal),
    select: (attemptId, asset) => {
      if (!asset?.eligible || typeof asset.account_id !== 'string' || !asset.account_id || asset.account_id !== asset.endpoint_id) throw new Error('Choose an eligible account.');
      return call(attemptId, '/assets/select', 'POST', { account_id: asset.account_id, endpoint_id: asset.endpoint_id });
    },
    cancel: attemptId => call(attemptId, '/cancel', 'POST'),
    retry: attemptId => call(attemptId, '/retry', 'POST'),
  };
}
export async function listSocialAttempts(api, signal) {
  const items = [];
  const seen = new Set();
  let cursor;
  do {
    const page = await api.listActive(cursor, signal);
    if (!Array.isArray(page?.items) || !page.items.every(item => validUuid(item.id))) throw new Error('Invalid active-attempt response.');
    items.push(...page.items);
    cursor = page.next_cursor;
    if (cursor && (typeof cursor !== 'string' || seen.has(cursor))) throw new Error('Invalid attempt pagination.');
    if (cursor) seen.add(cursor);
  } while (cursor);
  return items;
}
export function validateInstagramAuthorization(value) {
  const url = new URL(value);
  const allowed = String(process.env.REACT_APP_META_OAUTH_ALLOWED_HOSTS || '').split(',').map(host => host.trim().toLowerCase()).filter(Boolean);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !allowed.includes(url.hostname)) throw new Error('Invalid Meta authorization URL.');
  return value;
}
// Open from a real user click. An initially same-origin tab receives a copy of
// sessionStorage (including selected workspace), then loses its opener before
// navigating to Meta. If the browser blocks the popup, preserve scope in this tab.
export function openInstagramAuthorization(value) {
  const url = validateInstagramAuthorization(value);
  const tab = window.open("about:blank", "_blank");
  if (!tab) { window.location.assign(url); return; }
  try {
    tab.opener = null;
    tab.location.replace(url);
  } catch (error) {
    try { tab.close(); } catch { /* already closed */ }
    window.location.assign(url);
  }
}
