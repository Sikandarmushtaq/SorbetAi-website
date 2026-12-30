import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { advertisingApi as api } from '../../../services/dashboard/advertising.api';
import { currentWorkspaceId, isWorkspaceId } from '../../../services/workspaceScope';
import { useAuth } from '../../../context/AuthContext';
import './AdvertisingPage.css';
import { useOptionalDashboardToast } from '../../../components/dashboard/common/DashboardToastProvider';
import { takeAdvertisingReturn } from '../../../services/dashboard/advertisingReturn';
import AdvertisingInsights from './AdvertisingInsights';

// Only non-secret metadata is retained across the same-tab Meta redirect.
const attemptKey = 'bellbee:ads-attempt';
const ended = ['failed', 'expired', 'cancelled', 'completed'];
function readAttempt() {
  try { return JSON.parse(sessionStorage.getItem(attemptKey) || 'null'); } catch { return null; }
}
function clearAttempt() { sessionStorage.removeItem(attemptKey); }
const readable = value => String(value || 'unknown').replace(/_/g, ' ');

function resolveInsightsView(pathname, defaultToOverview = false) {
  const clean = pathname.replace(/\/+$/, '');
  if (clean.endsWith('/advertising/accounts') || clean.endsWith('/advertising/onboarding')) return 'accounts';
  if (clean.endsWith('/advertising/overview')) return 'overview';
  if (clean.endsWith('/advertising/campaigns')) return 'campaigns';
  if (/\/advertising\/campaigns\/[^/]+$/.test(clean)) return 'campaign';
  if (/\/advertising\/ad-sets\/[^/]+$/.test(clean)) return 'ad-set';
  if (/\/advertising\/ads\/[^/]+$/.test(clean)) return 'ad';
  return defaultToOverview ? 'overview' : 'accounts';
}

export default function AdvertisingPage({ restricted = false }) {
  const { user } = useAuth();
  const reduced = restricted || (user?.current_workspace?.access_manifest?.features?.advertising_restricted_management === true && !user?.current_workspace?.access_manifest?.modules?.includes('advertising'));
  return <AdvertisingContent restricted={reduced} />;
}
function AdvertisingContent({ restricted }) {
  const toast = useOptionalDashboardToast();
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { entityId } = useParams();
  const workspaceId = currentWorkspaceId();
  const [summary, setSummary] = useState(null);
  const [listing, setListing] = useState(null);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [attempt, setAttempt] = useState(null);
  const [found, setFound] = useState(null);
  const [chosen, setChosen] = useState([]);
  const [consent, setConsent] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pollRevision, setPollRevision] = useState(0);
  const lock = useRef(false);
  const handled = useRef(false);
  const load = useCallback(async signal => {
    const data = await api.accounts(signal);
    if (!Array.isArray(data?.items)) throw new Error('Invalid ad account list.');
    if (signal?.aborted) return;
    setListing(data);
    if (!restricted) {
      const value = await api.summary(signal);
      if (!signal?.aborted) setSummary(value);
    }
  }, [restricted]);
  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    load(abort.signal).catch(e => { if (!abort.signal.aborted) setError(e.message); })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [load]);
  const execute = useCallback(async action => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await action(); }
    catch (e) { setError(e.message || 'Advertising request failed.'); toast?.error('Advertising request failed', e.message); }
    finally { lock.current = false; setBusy(false); }
  }, [toast]);
  const refreshAfter = async () => {
    try { await load(); } catch (e) { setError(e.message); toast?.warning('Changes saved; refresh the accounts list', e.message); }
  };
  useEffect(() => {
    if (restricted || handled.current || !summary) return;
    handled.current = true;
    const callback = takeAdvertisingReturn();
    const saved = readAttempt();
    // The callback is bound to the originating workspace and user. Never
    // submit its completion code under a different workspace.
    if (callback?.result) { clearAttempt(); setNotice('Meta login: ' + readable(callback.result)); if (callback.result === 'failed' || callback.result === 'invalid') toast?.error('Meta login unsuccessful', readable(callback.result)); else toast?.info('Meta login', readable(callback.result)); }
    if (callback?.attemptId || callback?.code) {
      if (!isWorkspaceId(callback.attemptId) || !callback.code || saved?.id !== callback.attemptId ||
          saved?.workspaceId !== workspaceId || saved?.userId !== user?.id) {
        setError('This Meta login does not match the selected workspace and session. Return to the original workspace or start a new login.');
        toast?.error('Meta login does not match the selected workspace');
        return;
      }
      execute(async () => {
        const value = await api.complete(callback.attemptId, callback.code);
        setAttempt(value);
        if (!ended.includes(value?.status)) toast?.info('Meta login response received', 'Checking account discovery.');
      });
    } else if (summary.resumable_attempt?.attempt_id) {
      setAttempt({ ...summary.resumable_attempt, status: 'awaiting_selection' });
    }
  }, [summary, restricted, workspaceId, user?.id, execute, toast]);
  const attemptId = attempt?.attempt_id;
  const attemptStatus = attempt?.status;
  const discovery = found?.discovery;
  useEffect(() => {
    if (!attemptId) return;
    if (attemptStatus === 'failed') toast?.error('Meta login failed', readable(attempt?.error_code));
    else if (attemptStatus === 'expired') toast?.warning('Meta login expired', 'Start a new connection.');
    else if (attemptStatus === 'cancelled') toast?.info('Meta login cancelled');
  }, [attemptId, attemptStatus, attempt?.error_code, toast]);
  useEffect(() => {
    if (!attemptId || ended.includes(attemptStatus) || restricted || discovery === 'ready') return;
    const abort = new AbortController();
    let timer;
    const poll = async () => {
      try {
        const status = await api.status(attemptId, abort.signal);
        if (abort.signal.aborted) return;
        setAttempt(status);
        if (ended.includes(status.status)) { clearAttempt(); return; }
        if (status.status === 'awaiting_selection') {
          const data = await api.found(attemptId, abort.signal);
          if (abort.signal.aborted) return;
          setFound(data);
          if (data.discovery === 'ready') return;
        }
        timer = setTimeout(poll, 3000);
      } catch (e) { if (!abort.signal.aborted) setError(e.message); }
    };
    poll();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [attemptId, attemptStatus, discovery, restricted, pollRevision]);
  const capabilities = summary?.capabilities || listing?.capabilities || {};
  const counts = listing?.accounts || summary?.accounts || {};
  const allAccounts = useMemo(() => listing?.items || [], [listing]);

  // Show Overview & Ad Campaigns only when capabilities.insights is true AND at least one account exists
  const insightsAllowed = !restricted && capabilities.insights === true && allAccounts.length > 0;
  const hasActiveAttempt = Boolean(attempt && !ended.includes(attempt.status));
  const activeView = insightsAllowed
    ? resolveInsightsView(location.pathname, !hasActiveAttempt)
    : 'accounts';

  // Keep selected account valid for switcher (prefer first connected account)
  useEffect(() => {
    if (!allAccounts.length) {
      setSelectedAccountId('');
      return;
    }
    if (selectedAccountId && allAccounts.some(a => a.id === selectedAccountId)) return;
    const preferred = allAccounts.find(a => a.health === 'connected') || allAccounts[0];
    setSelectedAccountId(preferred?.id || '');
  }, [allAccounts, selectedAccountId]);

  const selectedAccount = allAccounts.find(a => a.id === selectedAccountId) || null;

  const navigateInsights = useCallback((targetView, id) => {
    if (targetView === 'accounts') navigate('/dashboard/advertising/accounts');
    else if (targetView === 'overview') navigate('/dashboard/advertising/overview');
    else if (targetView === 'campaigns') navigate('/dashboard/advertising/campaigns');
    else if (targetView === 'campaign' && id) navigate(`/dashboard/advertising/campaigns/${id}`);
    else if (targetView === 'ad-set' && id) navigate(`/dashboard/advertising/ad-sets/${id}`);
    else if (targetView === 'ad' && id) navigate(`/dashboard/advertising/ads/${id}`);
  }, [navigate]);

  const begin = connection => execute(async () => {
    const value = await (connection ? api.reauthorize(connection) : api.start());
    const url = new URL(value.authorization_url);
    if (url.protocol !== 'https:' || !['facebook.com','www.facebook.com'].includes(url.hostname) || !isWorkspaceId(value.attempt_id))
      throw new Error('Invalid Meta authorization URL.');
    sessionStorage.setItem(attemptKey, JSON.stringify({ id: value.attempt_id, workspaceId, userId: user.id }));
    window.location.assign(url.href);
  });
  const cancel = () => execute(async () => {
    await api.cancel(attemptId);
    clearAttempt(); setAttempt(null); setFound(null); setChosen([]); setConsent(false);
    toast?.success('Login cancelled');
    await refreshAfter();
  });
  const submit = () => execute(async () => {
    const body = { asset_ids: chosen };
    if (found.lost_accounts_confirmation) body.lost_accounts_confirmation = found.lost_accounts_confirmation;
    try {
      const result = await api.select(attemptId, body);
      const message = result.replayed ? 'Selection already completed.' : 'Ad account connection updated.';
      setNotice(message); toast?.success(message);
      clearAttempt(); setAttempt(null); setFound(null); setChosen([]); setConsent(false);
      await refreshAfter();
    } catch (e) {
      if (['ADVERTISING_409_ACCOUNTS_LOST','ADVERTISING_409_ACCOUNT_UNAVAILABLE','ADVERTISING_409_LIMIT_REACHED'].includes(e.code)) {
        const fresh = await api.found(attemptId);
        setFound(fresh); setChosen([]); setConsent(false);
      } else if (e.code === 'ADVERTISING_409_SELECTION_CONFLICT') {
        setAttempt(null); setFound(null); clearAttempt(); await load();
      }
      throw e;
    }
  });
  const disconnect = (account, whole) => execute(async () => {
    const accounts = whole ? listing.items.filter(x => x.connection?.id === account.connection.id) : [account];
    if (whole && accounts.length !== account.connection.account_count) { await load(); throw new Error('Connection account list changed. Review the refreshed list.'); }
    if (!window.confirm('Disconnect '+accounts.map(x => x.name || x.external_account_id).join(', ')+' from Bellbee? Ads already running at Meta will continue and may still cost money.')) return;
    if (whole) await api.disconnectConnection(account.connection.id, accounts.map(x => x.id));
    else await api.disconnectAccount(account.id);
    setNotice('Disconnected from Bellbee.'); toast?.success('Disconnected from Bellbee');
    await refreshAfter();
  });
  const rows = allAccounts.filter(x =>
    [x.name, x.external_account_id, x.connection?.business_name].some(v => String(v || '').toLowerCase().includes(search.toLowerCase())) &&
    (!filter || x.health === filter));
  return <section className="bb-ads">
    <header className="bb-ads-header"><div><h1>{restricted ? "Ad connections" : "Ad Manager"}</h1><p>Connect and manage access to Meta ad accounts{insightsAllowed ? ' and review read-only Meta Ads insights' : ''}.</p></div>
      {!restricted && capabilities.connect && counts.remaining > 0 && (!attempt || ended.includes(attempt.status)) && <button className="dp-primary-button" disabled={busy || loading} onClick={() => begin()}>Connect Meta account</button>}</header>

    {insightsAllowed && (
      <div className="bb-ads-subnav">
        <div className="bb-ads-tabs" role="tablist" aria-label="Ad Manager sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'overview'}
            className={`bb-ads-tab ${activeView === 'overview' ? 'is-active' : ''}`}
            onClick={() => navigateInsights('overview')}
          >
            Overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={['campaigns', 'campaign', 'ad-set', 'ad'].includes(activeView)}
            className={`bb-ads-tab ${['campaigns', 'campaign', 'ad-set', 'ad'].includes(activeView) ? 'is-active' : ''}`}
            onClick={() => navigateInsights('campaigns')}
          >
            Ad Campaigns
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'accounts'}
            className={`bb-ads-tab ${activeView === 'accounts' ? 'is-active' : ''}`}
            onClick={() => navigateInsights('accounts')}
          >
            Ad Accounts
          </button>
        </div>

        {activeView !== 'accounts' && (
          <label className="bb-ads-switcher">
            <small>Ad account</small>
            <select
              aria-label="Select Meta ad account"
              value={selectedAccountId}
              onChange={e => setSelectedAccountId(e.target.value)}
            >
              {allAccounts.map(acc => (
                <option key={acc.id} value={acc.id}>
                  {acc.name || acc.external_account_id}{acc.health !== 'connected' ? ` (${readable(acc.health)})` : ''}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    )}

    {error && <p className="bb-ads-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {loading ? <p role="status">Loading ad accounts…</p> : activeView !== 'accounts' ? (
      selectedAccount?.health !== 'connected' ? (
        <div className="bb-ads-panel">
          <div className="bb-ads-banner">
            Reports are only available for connected ad accounts. Current status: <strong>{readable(selectedAccount?.health)}</strong>.
          </div>
          {capabilities.reauthorize && selectedAccount?.actions?.reauthorize && selectedAccount?.connection?.id && (
            <div className="bb-ads-actions">
              <button
                type="button"
                className="dp-primary-button"
                disabled={busy}
                onClick={() => begin(selectedAccount.connection.id)}
              >
                Reauthorize connection
              </button>
            </div>
          )}
        </div>
      ) : (
        <AdvertisingInsights
          account={selectedAccount}
          view={activeView}
          entityId={entityId}
          onNavigate={navigateInsights}
          onReauthorize={connectionId => begin(connectionId)}
        />
      )
    ) : <>
      {(restricted || summary?.enabled === false) && <p className="bb-ads-banner">Ad Manager is unavailable. Existing connections can be removed where permitted.</p>}
      <div className="bb-ads-stats">{[['Connected',counts.connected],['Account limit',counts.limit],['Available slots',counts.remaining],['Connection issues',counts.connection_issues]].map(([k,v]) => <div key={k}><small>{k}</small><strong>{v ?? '—'}</strong></div>)}</div>
      {attempt && !ended.includes(attempt.status) && <div className="bb-ads-panel"><h2>{found?.kind === 'reauthorize' ? 'Renew connection' : 'Choose ad accounts'}</h2>
        <p>{found?.discovery === 'ready' ? (found.business_name || 'Meta accounts') : 'Waiting for Meta account discovery…'}</p>
        {found?.discovery === 'ready' && <>
          {!found.items?.length && <p>No accounts were shared by Meta.</p>}
          {(found.items || []).map(row => <label key={row.asset_id} className="bb-ads-choice"><input type="checkbox" checked={chosen.includes(row.asset_id)} disabled={busy || found.kind === 'reauthorize' || !row.selectable || (!chosen.includes(row.asset_id) && chosen.length >= Math.min(50, found.remaining))} onChange={e => setChosen(old => e.target.checked ? [...old,row.asset_id] : old.filter(x => x !== row.asset_id))}/><span><strong>{row.name || row.external_account_id}</strong><small>{row.currency || '—'} · Meta status: {readable(row.meta_status)} · Access: {readable(row.meta_access)}{row.meta_access === 'analyze' ? ' (analysis only)' : ''}{row.not_selectable_reason ? ' · '+readable(row.not_selectable_reason) : ''}</small></span></label>)}
          {!!found.lost_accounts?.length && <div className="bb-ads-banner"><p>These accounts will lose access: {found.lost_accounts.map(x => x.name || x.external_account_id).join(', ')}</p><label><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}/> I confirm this change.</label></div>}
          <button className="dp-primary-button" disabled={busy || (found.kind !== 'reauthorize' && !chosen.length) || (!!found.lost_accounts?.length && !consent)} onClick={submit}>Confirm {found.kind === 'reauthorize' ? 'renewal' : 'selection'}</button>
        </>}
        {found?.discovery !== 'ready' && error && <button className="dp-secondary-button" disabled={busy} onClick={() => {setError('');setPollRevision(n=>n+1);}}>Retry discovery</button>}
        <button className="dp-secondary-button" disabled={busy} onClick={cancel}>Cancel login</button>
      </div>}
      {attempt && ended.includes(attempt.status) && <p role="status">Login {readable(attempt.status)}{attempt.error_code ? ': '+readable(attempt.error_code) : ''}</p>}
      <div className="bb-ads-panel"><div className="bb-ads-header"><h2>Connected accounts</h2><button className="dp-secondary-button" disabled={busy} onClick={() => execute(async () => { await load(); toast?.success('Ad accounts refreshed'); })}>Refresh</button></div>
        <div className="bb-ads-filters"><input aria-label="Search accounts" placeholder="Search ad accounts" value={search} onChange={e => setSearch(e.target.value)}/><select aria-label="Connection health" value={filter} onChange={e => setFilter(e.target.value)}><option value="">All connection states</option><option value="connected">Connected</option><option value="reauthorization_required">Reauthorization required</option><option value="access_lost">Access lost</option></select></div>
        {!rows.length && <p>No matching connected ad accounts.</p>}
        {rows.map(row => <article key={row.id} className="bb-ads-account"><div><strong>{row.name || row.external_account_id}</strong><small>{row.external_account_id} · {row.currency || '—'} · {row.timezone_name || '—'}</small><small>{row.connection?.business_name || 'Meta business'}</small><small>Connection: {readable(row.health)}{row.health_reason ? ' · '+readable(row.health_reason) : ''}</small><small>Meta status: {readable(row.meta_status)}{row.is_stale ? ' (last known)' : ''} · Access: {readable(row.meta_access)}</small><small>Last check: {row.last_checked_at ? new Date(row.last_checked_at).toLocaleString() : '—'}</small></div><div className="bb-ads-actions">
          {insightsAllowed && row.health === 'connected' && <button className="dp-secondary-button" disabled={busy} onClick={() => { setSelectedAccountId(row.id); navigateInsights('overview'); }}>View insights</button>}
          {!restricted && capabilities.reauthorize && row.actions?.reauthorize && <button className="dp-secondary-button" disabled={busy} onClick={() => begin(row.connection.id)}>Reauthorize connection</button>}
          {capabilities.disconnect_account && row.actions?.disconnect && <button className="dp-secondary-button" disabled={busy} onClick={() => disconnect(row,false)}>Disconnect account</button>}
          {capabilities.disconnect_connection && row.actions?.disconnect && row.connection?.id && <button className="dp-secondary-button" disabled={busy} onClick={() => disconnect(row,true)}>Disconnect connection</button>}
        </div></article>)}
      </div>
    </>}
  </section>;
}
