import { apiRequest } from '../apiClient';
import { CURRENT_WORKSPACE_PATH } from '../apiConfig';
import { isWorkspaceId } from '../workspaceScope';

const base = CURRENT_WORKSPACE_PATH + '/advertising';
const attempts = base + '/onboarding/attempts';
function id(value) {
  if (!isWorkspaceId(value)) throw new Error('Invalid advertising ID.');
  return encodeURIComponent(value);
}
const call = (path, method = 'GET', body, signal) =>
  apiRequest(path, { method, body, signal, requireSuccess: true });
export const advertisingApi = {
  summary: signal => call(base + '/summary', 'GET', undefined, signal),
  accounts: signal => call(base + '/accounts', 'GET', undefined, signal),
  start: () => call(attempts, 'POST'),
  status: (attempt, signal) => call(attempts + '/' + id(attempt), 'GET', undefined, signal),
  complete: (attempt, completion_code) => call(attempts + '/' + id(attempt) + '/complete', 'POST', { completion_code }),
  found: (attempt, signal) => call(attempts + '/' + id(attempt) + '/accounts', 'GET', undefined, signal),
  cancel: attempt => call(attempts + '/' + id(attempt) + '/cancel', 'POST'),
  select: (attempt, body) => call(attempts + '/' + id(attempt) + '/accounts/select', 'POST', body),
  reauthorize: connection => call(base + '/connections/' + id(connection) + '/reauthorize', 'POST'),
  disconnectAccount: account => call(base + '/accounts/' + id(account) + '/disconnect', 'POST'),
  disconnectConnection: (connection, account_ids) => call(base + '/connections/' + id(connection) + '/disconnect', 'POST', { account_ids }),
};
