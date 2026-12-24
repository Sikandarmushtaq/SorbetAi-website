// Per-document scope: a workspace switch reloads the dashboard so old
// callbacks, drafts and module state cannot issue requests in the new scope.
import { CURRENT_WORKSPACE_PATH } from './apiConfig';

export const WORKSPACE_DIRECTORY_PATH = CURRENT_WORKSPACE_PATH.replace(/\/current$/, '');
const notificationsPath = process.env.REACT_APP_API_NOTIFICATIONS_PATH?.trim().replace(/\/+$/, '');
const specialPaths = [process.env.REACT_APP_API_WEBSITE_CHAT_PATH, process.env.REACT_APP_API_SUGGESTIONS_PATH, process.env.REACT_APP_API_REFERRALS_PATH].filter(Boolean).map(path => path.trim().replace(/\/+$/, ''));
const under = (path, base) => Boolean(base && (path === base || path.startsWith(base + '/')));
export const isWorkspaceId = id => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
const storageKey = userId => 'bellbee:workspace:' + userId;
let activeId = '';
let controller = new AbortController();
let closed = false;

export function savedWorkspace(userId) {
  try { return sessionStorage.getItem(storageKey(userId)) || ''; } catch { return ''; }
}
export function rememberWorkspace(userId, id) {
  if (id && !isWorkspaceId(id)) throw new Error('Invalid workspace ID.');
  // Persistence is required before switching documents; don't silently select
  // a different workspace if storage is unavailable.
  if (id) sessionStorage.setItem(storageKey(userId), id);
  else sessionStorage.removeItem(storageKey(userId));
}
export function activateWorkspace(id) {
  if (!isWorkspaceId(id)) throw new Error('Invalid workspace ID.');
  controller.abort();
  controller = new AbortController();
  activeId = id;
  closed = false;
}
export function stopWorkspace() {
  closed = true;
  controller.abort();
}
export function resetWorkspace() {
  stopWorkspace();
  activeId = '';
}
export const currentWorkspaceId = () => activeId;

export function workspaceRequest(path) {
  const [pathname, query = ''] = path.split('?');
  if (under(pathname, notificationsPath)) return new URLSearchParams(query).get('scope') === 'workspace';
  return under(pathname, CURRENT_WORKSPACE_PATH) || specialPaths.some(base => under(pathname, base));
}

export function workspaceFailure(code, id) {
  if (id !== activeId || closed) return;
  if (!['WORKSPACE_400_INVALID_ID','WORKSPACE_HEADER_REQUIRED','WORKSPACE_403','WORKSPACE_403_NONE','WORKSPACE_SUSPENDED','WORKSPACE_INACTIVE'].includes(code)) return;
  stopWorkspace();
  window.dispatchEvent(new CustomEvent('bellbee:workspace-error', { detail: { code, id } }));
}

// Snapshot headers once, before token refresh, for both REST and streaming.
// Never silently replace an explicitly stale ID with the current ID.
export function bindWorkspace(path, options = {}) {
  if (!workspaceRequest(path)) {
    const headers = new Headers(options.headers || {});
    headers.delete('X-Workspace-Id');
    return { options: { ...options, headers }, release() {} };
  }
  const headers = new Headers(options.headers || {});
  const explicit = headers.get('X-Workspace-Id');
  if (closed || !activeId || (explicit && explicit.toLowerCase() !== activeId.toLowerCase())) {
    const error = new Error('Select an accessible workspace before continuing.');
    error.code = 'WORKSPACE_SCOPE_UNAVAILABLE';
    throw error;
  }
  const id = activeId;
  const scopeSignal = controller.signal;
  const callerSignal = options.signal;
  const request = new AbortController();
  const cancel = () => request.abort();
  for (const signal of [scopeSignal, callerSignal]) {
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort', cancel, { once: true });
  }
  headers.set('X-Workspace-Id', id);
  return {
    id, options: { ...options, headers, signal: request.signal },
    release() {
      scopeSignal.removeEventListener('abort', cancel);
      callerSignal?.removeEventListener('abort', cancel);
    },
  };
}