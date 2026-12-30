import { apiRequest } from '../apiClient';
import { CURRENT_WORKSPACE_PATH } from '../apiConfig';
import { isWorkspaceId } from '../workspaceScope';

const base = CURRENT_WORKSPACE_PATH + '/advertising';
const attempts = base + '/onboarding/attempts';

function id(value) {
  if (!isWorkspaceId(value)) throw new Error('Invalid advertising ID.');
  return encodeURIComponent(value);
}

function withQuery(path, query = {}) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    if (Array.isArray(value)) {
      value.forEach((item) => {
        if (item !== undefined && item !== null && item !== '') {
          params.append(key, String(item));
        }
      });
    } else {
      params.set(key, String(value));
    }
  });
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

const accountPath = (accountId, suffix = '') => `${base}/accounts/${id(accountId)}${suffix}`;

const call = (path, method = 'GET', body, signal) =>
  apiRequest(path, { method, body, signal, requireSuccess: true });

export const advertisingApi = {
  // Phase 03D: summary, accounts, onboarding & disconnect
  summary: (signal) => call(base + '/summary', 'GET', undefined, signal),
  accounts: (signal) => call(base + '/accounts', 'GET', undefined, signal),
  start: () => call(attempts, 'POST'),
  status: (attempt, signal) => call(attempts + '/' + id(attempt), 'GET', undefined, signal),
  complete: (attempt, completion_code) => call(attempts + '/' + id(attempt) + '/complete', 'POST', { completion_code }),
  found: (attempt, signal) => call(attempts + '/' + id(attempt) + '/accounts', 'GET', undefined, signal),
  cancel: (attempt) => call(attempts + '/' + id(attempt) + '/cancel', 'POST'),
  select: (attempt, body) => call(attempts + '/' + id(attempt) + '/accounts/select', 'POST', body),
  reauthorize: (connection) => call(base + '/connections/' + id(connection) + '/reauthorize', 'POST'),
  disconnectAccount: (account) => call(base + '/accounts/' + id(account) + '/disconnect', 'POST'),
  disconnectConnection: (connection, account_ids) => call(base + '/connections/' + id(connection) + '/disconnect', 'POST', { account_ids }),

  // Phase 04: read-only Meta Ads Insights (one ad account at a time, local data only)
  overview: (accountId, query, signal) =>
    call(withQuery(accountPath(accountId, '/overview'), query), 'GET', undefined, signal),
  trends: (accountId, query, signal) =>
    call(withQuery(accountPath(accountId, '/trends'), query), 'GET', undefined, signal),
  campaigns: (accountId, query, signal) =>
    call(withQuery(accountPath(accountId, '/campaigns'), query), 'GET', undefined, signal),
  campaignDetail: (accountId, campaignId, query, signal) =>
    call(withQuery(accountPath(accountId, '/campaigns/' + id(campaignId)), query), 'GET', undefined, signal),
  adSets: (accountId, query, signal) =>
    call(withQuery(accountPath(accountId, '/ad-sets'), query), 'GET', undefined, signal),
  adSetDetail: (accountId, adSetId, query, signal) =>
    call(withQuery(accountPath(accountId, '/ad-sets/' + id(adSetId)), query), 'GET', undefined, signal),
  ads: (accountId, query, signal) =>
    call(withQuery(accountPath(accountId, '/ads'), query), 'GET', undefined, signal),
  adDetail: (accountId, adId, query, signal) =>
    call(withQuery(accountPath(accountId, '/ads/' + id(adId)), query), 'GET', undefined, signal),
  syncStatus: (accountId, signal) =>
    call(accountPath(accountId, '/sync-status'), 'GET', undefined, signal),
  refresh: (accountId, body = {}) => {
    const payload = {};
    if (body.preset) payload.preset = body.preset;
    if (body.preset === 'custom' && body.since) payload.since = body.since;
    if (body.preset === 'custom' && body.until) payload.until = body.until;
    if (body.level) payload.level = body.level;
    return call(accountPath(accountId, '/refresh'), 'POST', payload);
  },
};
