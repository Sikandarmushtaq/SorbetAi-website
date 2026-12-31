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
let restricted = false;
let livePermissions = null;
export function updateWorkspacePermissions(permissions){livePermissions = Array.isArray(permissions)?new Set(permissions):null;}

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
export function activateWorkspace(id, restrictedMode = false) {
  if (!isWorkspaceId(id)) throw new Error('Invalid workspace ID.');
  controller.abort();
  controller = new AbortController();
  activeId = id;
  closed = false; restricted = restrictedMode; livePermissions = null;
}
export function stopWorkspace() {
  closed = true;
  controller.abort();
}
export function stopRestrictedWorkspace(id) {
  if (restricted && activeId === id) stopWorkspace();
}
export function resetWorkspace() {
  stopWorkspace();
  activeId = ''; restricted=false; livePermissions=null;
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

// Client-side defence in depth. The backend remains authoritative.
function checkAction(path, options) {
  if (!livePermissions) return;
  const method = String(options.method || 'GET').toUpperCase();
  if (['GET','HEAD','OPTIONS'].includes(method)) return;
  const route=path.split('?')[0];
  const suffix=route.startsWith(CURRENT_WORKSPACE_PATH)?route.slice(CURRENT_WORKSPACE_PATH.length):'';
  let key;
  if (suffix==='') { if (route===CURRENT_WORKSPACE_PATH) key='workspace:update'; }
  else if (/^\/products(?:\/|$)/.test(suffix))key='products:write';
  else if (/^\/services(?:\/|$)/.test(suffix))key='services:write';
  else if (/^\/channels(?:\/|$)/.test(suffix))key='channels:manage';
  else if (/^\/appointments(?:\/|$)/.test(suffix))key='appointments:write';
  else if (/^\/orders(?:\/|$)/.test(suffix))key=options.body?.status?'orders:update_status':'orders:write';
  else if (/^\/requests(?:\/|$)/.test(suffix))key='requests:update';
  else if (/^\/message-templates(?:\/|$)/.test(suffix))key='templates:manage';
  else if (/^\/(?:campaigns|contacts|contact-lists)(?:\/|$)/.test(suffix))key='campaigns:manage';
  else if (/^\/social\/(?:connect|connections|settings)(?:\/|$)/.test(suffix) || /^\/social\/posts\/[^/]+\/(?:settings|reply-mode)(?:\/|$)/.test(suffix))key='social:manage';
  else if (/^\/social\/(?:comments\/[^/]+\/(?:suggestions|reply|hide|unhide|ignore)|suggestions\/[^/]+\/(?:accept|reject)|scheduled-replies)(?:\/|$)/.test(suffix))key='social:reply';
  else if (/^\/social\/(?:drafts|publications)(?:\/|$)/.test(suffix))key='social:publish';
  else if (/^\/conversations\/[^/]+/.test(suffix)) {
    const last=suffix.split('/').pop();
    const actions={read:'conversations:read_receipt',typing:'conversations:typing',takeover:'conversations:takeover',accept:'conversations:takeover','return-to-ai':'conversations:return_to_ai',close:'conversations:close',reopen:'conversations:reopen',attachments:'attachments:send',resend:'conversations:resend','opt-out':'conversations:reply'};
    key=actions[last]||(last==='messages'&&options.body?.message_type==='template'?'templates:send':last==='assign'?null:method==='DELETE'&&suffix.split('/').length===3?'conversations:manage':'conversations:reply');
    if(last==='messages'&&options.body?.message_type&&['image','document','video','audio'].includes(options.body.message_type)&&!livePermissions.has('attachments:send'))throw new Error('Attachment sending is not permitted.');
  }
  if(key&&!livePermissions.has(key))throw new Error('This action is not permitted in your current workspace.');
}

// Snapshot headers once, before token refresh, for both REST and streaming.
// Never silently replace an explicitly stale ID with the current ID.
export function bindWorkspace(path, options = {}) {
  if (!workspaceRequest(path)) {
    const headers = new Headers(options.headers || {});
    headers.delete('X-Workspace-Id');
    const orgBase = process.env.REACT_APP_API_ORGANIZATIONS_PATH?.trim().replace(/\/+$/, '') + '/current';
    if (!under(path.split('?')[0], orgBase)) headers.delete('X-Organization-Id');
    else if (!isWorkspaceId(headers.get('X-Organization-Id'))) throw new Error('Select an organization first.');
    return { options: { ...options, headers }, release() {} };
  }
  const headers = new Headers(options.headers || {});
  headers.delete('X-Organization-Id');
  const explicit = headers.get('X-Workspace-Id');
  if (closed || !activeId || (explicit && explicit.toLowerCase() !== activeId.toLowerCase())) {
    const error = new Error('Select an accessible workspace before continuing.');
    error.code = 'WORKSPACE_SCOPE_UNAVAILABLE';
    throw error;
  }
  if (restricted) {
    const route = path.split('?')[0];
    const method = String(options.method || 'GET').toUpperCase();
    const suffix = route.slice(CURRENT_WORKSPACE_PATH.length);
    const support = process.env.REACT_APP_API_SUPPORT_TICKETS_PATH?.trim().replace(/\/+$/, '');
    const supportSuffix = support && route.startsWith(support + '/') ? route.slice(support.length) : '';
    const allowed = (method === 'GET' && ['', '/access', '/advertising/accounts'].includes(suffix)) ||
      (method === 'POST' && /^\/advertising\/(accounts|connections)\/[^/]+\/disconnect$/.test(suffix)) ||
      (route === support && ['GET','POST'].includes(method)) ||
      (method === 'GET' && /^\/[^/]+(?:\/attachments\/[^/]+\/download)?$/.test(supportSuffix));
    if (!allowed) throw new Error('This operation is unavailable while the workspace is blocked.');
  } else checkAction(path, options);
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