import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, MessageCircle, RefreshCw, ShieldCheck, LoaderCircle, Lock } from 'lucide-react';
import { FiInstagram as Instagram } from 'react-icons/fi';
import { channelsApi } from '../../../services/dashboard/channels.api';
import { prepareMetaSdk } from '../../../services/dashboard/meta-sdk';
import { getCurrentWorkspace } from '../../../services/apiClient';
import { useAuth } from '../../../context/AuthContext';
import { useDashboardToast } from '../../../components/dashboard/common/DashboardToastProvider';
import { validUuid, makeSocialOnboardingApi, listSocialAttempts, terminalSocialAttempt, socialChannel, socialConnected, socialError, validateInstagramAuthorization, openInstagramAuthorization } from '../../../services/dashboard/meta-onboarding.api';
import './FacebookInstagramPage.css';

const label = value => String(value || 'unknown').replaceAll('_', ' ');
const live = item => item.status !== 'disconnected';
const notifyChange = () => window.dispatchEvent(new Event('bellbee:channels-changed'));
const denialText = { cancelled: 'Authorization was cancelled.', invalid_state: 'The authorization session was invalid.', exchange_failed: 'Meta authorization exchange failed.', denied: 'Meta authorization was denied.', error: 'Meta authorization failed.' };

function SocialCard({ type, workspaceId, canManage, channel, refreshSummary, summaryError, returnedId, denial, onDismissReturn }) {
  const title = type === 'messenger' ? 'Messenger' : 'Instagram';
  const api = useMemo(() => makeSocialOnboardingApi(type, workspaceId), [type, workspaceId]);
  const toast = useDashboardToast();
  const [attempts, setAttempts] = useState([]);
  const [attempt, setAttempt] = useState(null);
  const [assets, setAssets] = useState([]);
  const [selected, setSelected] = useState('');
  const [prepared, setPrepared] = useState(null);
  const [busy, setBusy] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pollError, setPollError] = useState('');
  const [recoveryError, setRecoveryError] = useState('');
  const [assetError, setAssetError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const alive = useRef(false);
  const lock = useRef(false);
  const terminalNotices = useRef(new Map());
  const memory = useRef(null); // OAuth nonce and authorization URL stay in memory only.
  const currentId = attempt?.id;
  const currentStatus = attempt?.status;
  const notifyResult = useCallback(next => {
    if (!next?.id || !terminalSocialAttempt(next.status)) return false;
    const key = `${next.status}:${next.error_code || ''}`;
    if (terminalNotices.current.get(next.id) === key) return true;
    terminalNotices.current.set(next.id, key);
    const message = `${title} setup ${label(next.status)}`;
    const detail = next.error_code ? label(next.error_code) : undefined;
    if (['completed', 'cancelled'].includes(next.status)) toast.success(message, detail);
    else if (next.status === 'failed') toast.error(message, detail);
    else toast.warning(message, detail);
    return true;
  }, [title, toast]);
  const clearPrepared = useCallback(() => { memory.current = null; if (alive.current) setPrepared(null); }, []);
  const loadActive = useCallback(async signal => {
    try {
      const items = await listSocialAttempts(api, signal);
      if (!alive.current || signal?.aborted) return;
      setAttempts(items); setRecoveryError('');
      setAttempt(previous => previous || (!returnedId && items.length === 1 ? items[0] : null));
    } catch (failure) {
      if (alive.current && !signal?.aborted) setRecoveryError(socialError(failure));
    } finally { if (alive.current && !signal?.aborted) setLoading(false); }
  }, [api, returnedId]);
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    loadActive(controller.signal);
    if (returnedId) {
      if (!validUuid(returnedId)) setError('Invalid onboarding return link.');
      else setAttempt({ id: returnedId, status: 'created' });
    }
    return () => { alive.current = false; controller.abort(); memory.current = null; };
  }, [loadActive, returnedId]);

  // Recursive polling: no overlapping GETs; stop on terminal states or workspace/page change.
  useEffect(() => {
    if (!currentId || terminalSocialAttempt(currentStatus) || busy) return undefined;
    const controller = new AbortController();
    let timer;
    async function poll() {
      try {
        const next = await api.get(currentId, controller.signal);
        if (controller.signal.aborted) return;
        if (next?.id !== currentId || typeof next.status !== 'string') throw new Error('Unexpected onboarding response.');
        setAttempt(next); setPollError('');
        if (next.status !== 'created') clearPrepared();
        if (notifyResult(next)) return;
        timer = window.setTimeout(poll, 2500);
      } catch (failure) {
        if (controller.signal.aborted) return;
        setPollError(socialError(failure));
        if (![401, 403, 404, 410].includes(failure?.status)) timer = window.setTimeout(poll, 5000);
      }
    }
    poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [api, currentId, currentStatus, reloadKey, clearPrepared, busy, notifyResult]);

  useEffect(() => {
    if (!currentId || !terminalSocialAttempt(currentStatus)) return;
    clearPrepared(); loadActive(); refreshSummary(); notifyChange();
  }, [currentId, currentStatus, clearPrepared, loadActive, refreshSummary]);

  useEffect(() => {
    if (denial) toast.error(`${title} authorization failed`, denial);
  }, [denial, title, toast]);

  useEffect(() => {
    setAssets([]); setSelected(''); setAssetError('');
    if (currentStatus !== 'awaiting_asset_selection' || !currentId) return undefined;
    const controller = new AbortController();
    api.assets(currentId, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(result?.items)) throw new Error('Invalid asset response.');
      setAssets(result.items);
    }).catch(failure => { if (!controller.signal.aborted) setAssetError(socialError(failure)); });
    return () => controller.abort();
  }, [api, currentId, currentStatus, reloadKey]);

  async function run(name, action) {
    if (!canManage || lock.current) return;
    lock.current = true; setBusy(name); setError('');
    try { await action(); }
    catch (failure) { if (alive.current) { setError(socialError(failure)); toast.error(`${title} setup`, socialError(failure)); } }
    finally { lock.current = false; if (alive.current) setBusy(''); }
  }
  async function start(targetId) {
    await run('create', async () => {
      const result = await api.create(targetId);
      if (!alive.current) return;
      if (!validUuid(result?.attempt_id)) throw new Error('The backend did not return an attempt ID.');
      setAttempt({ id: result.attempt_id, kind: result.kind, status: result.status || 'created', expires_at: result.expires_at });
      setAttempts(previous => [...previous.filter(item => item.id !== result.attempt_id), { id: result.attempt_id, status: 'created', kind: result.kind, can_cancel: true }]);
      if (type === 'messenger') {
        const fb = result.fb_login;
        if (!result.nonce || !result.app_id || !fb?.config_id || fb.response_type !== 'code' || fb.override_default_response_type !== true) throw new Error('Invalid Messenger login configuration. Cancel this attempt and try again.');
        const FB = await prepareMetaSdk(result.app_id);
        if (!alive.current) return;
        memory.current = { id: result.attempt_id, nonce: result.nonce, FB, options: { config_id: fb.config_id, response_type: fb.response_type, override_default_response_type: fb.override_default_response_type } };
        setPrepared({ id: result.attempt_id, type });
      } else {
        setPrepared({ id: result.attempt_id, type, url: validateInstagramAuthorization(result.authorization_url) });
      }
      toast.success(`${title} setup prepared`, 'Continue with Meta to authorize your account.');
      refreshSummary();
    });
  }
  function launchMessenger() {
    const session = memory.current;
    if (!canManage || !session || session.id !== currentId || currentStatus !== 'created' || lock.current) return;
    lock.current = true; setBusy('login'); setError('');
    const timeout = window.setTimeout(() => {
      if (alive.current && lock.current && memory.current === session) { clearPrepared(); lock.current = false; setBusy(''); setError('No authorization response yet. Cancel this attempt before restarting.'); toast.warning('Authorization timed out', 'Cancel this attempt before restarting.'); }
    }, 120000);
    try {
      // The Meta SDK requires a regular function callback, not an AsyncFunction.
      const handleAuthorization = async response => {
        window.clearTimeout(timeout);
        if (!alive.current || memory.current !== session) return;
        lock.current = true; setBusy('complete');
        try {
          const code = response?.authResponse?.code;
          if (typeof code !== 'string' || !code) throw new Error('No authorization code was returned. Cancel the attempt or try authorization again.');
          // Never persist or log the nonce/code; do not replay complete on failure.
          clearPrepared();
          const next = await api.complete(session.id, session.nonce, code);
          if (alive.current && next?.id === session.id) { setAttempt(next); if (!notifyResult(next)) toast.success('Authorization submitted', 'Waiting for backend status.'); }
          if (alive.current) setReloadKey(value => value + 1);
        } catch (failure) { if (alive.current) { setError(socialError(failure)); toast.error(`${title} authorization failed`, socialError(failure)); setReloadKey(value => value + 1); } }
        finally { lock.current = false; if (alive.current) setBusy(''); }
      };
      // Open synchronously inside the click. The handler owns its async error handling.
      session.FB.login(function (response) {
        void handleAuthorization(response);
      }, session.options);
    } catch (failure) { window.clearTimeout(timeout); lock.current = false; setBusy(''); setError(socialError(failure)); toast.error(`${title} authorization failed`, socialError(failure)); }
  }
  function chooseAttempt(item) {
    clearPrepared(); setError(''); setPollError(''); setAttempt(item); setReloadKey(value => value + 1);
  }
  function mutateAttempt(action, fn) {
    return run(action, async () => {
      let next = await fn();
      if (action === 'retry' && (next?.id !== currentId || !next.status)) next = await api.get(currentId);
      if (!alive.current) return;
      clearPrepared();
      if (action === 'retry') terminalNotices.current.delete(currentId);
      if (next?.id === currentId && typeof next.status === 'string') {
        setAttempt(next);
        if (!notifyResult(next)) toast.success(action === 'select' ? 'Account selection submitted' : action === 'retry' ? 'Retry accepted' : 'Cancellation requested', 'Waiting for backend status.');
      } else if (action === 'cancel') { setAttempt(previous => ({ ...previous, status: 'cancelled' })); toast.success('Setup cancellation accepted'); }
      else toast.success('Setup request accepted', 'Waiting for backend status.');
      // Otherwise poll the authoritative attempt; do not invent a provisioning status.
      setReloadKey(value => value + 1); await loadActive(); refreshSummary(); notifyChange();
    });
  }
  function disconnect(item, endpoint = false) {
    if (!window.confirm(`Disconnect this ${endpoint ? 'endpoint' : 'connection'}? Incoming routing will stop locally. Meta app permissions are not removed.`)) return;
    run('disconnect', async () => {
      if (endpoint) await channelsApi.disconnectEndpoint(item.id, item.endpoint_version, workspaceId);
      else await channelsApi.disconnectConnection(item.id, item.connection_version, workspaceId);
      await refreshSummary(); notifyChange();
      toast.info('Disconnection requested', 'Status will update after the backend completes disconnection.');
    });
  }
  function changeEndpoint(item, field) {
    if (!window.confirm(`Change ${field.replace('_enabled', '')} setting for this endpoint?`)) return;
    run(field, async () => {
      try {
        if (field === 'ai_enabled') await channelsApi.ai(item.id, item.endpoint_version, !item.ai_enabled, workspaceId);
        else await channelsApi.update(item.id, item.endpoint_version, { [field]: !item[field] }, workspaceId);
        if (alive.current) toast.success(`${field === 'ai_enabled' ? 'AI' : field.replace('_enabled', '')} setting updated`);
      } finally { await refreshSummary(); notifyChange(); }
    });
  }
  const connected = !summaryError && socialConnected(channel);
  const pending = currentId && !terminalSocialAttempt(currentStatus);
  const capacityKnown = ['allocated', 'reserved', 'endpoint_limit'].every(key => Number.isInteger(channel?.[key]) && channel[key] >= 0);
  const noSlot = capacityKnown && channel.allocated + channel.reserved >= channel.endpoint_limit;
  const blocked = !canManage || Boolean(busy) || loading || Boolean(recoveryError || summaryError) || !channel;
  const attemptRow = attempts.find(item => item.id === currentId);
  return (
    <section className="fi-main-card fi-social-card" id={type} aria-label={title}>
      <div className="fi-social-heading"><span className={type === 'messenger' ? 'fi-facebook-icon' : 'fi-instagram-icon'}>{type === 'messenger' ? <MessageCircle color="#1877f2" size={25} /> : <Instagram color="#e1306c" size={25} />}</span><div><h2>{title}</h2><p>{type === 'messenger' ? 'Connect a Facebook Page' : 'Connect an Instagram professional account'}</p></div><span className="fi-status">{summaryError ? 'Unavailable' : connected ? 'Connected' : loading ? 'Checking…' : !channel ? 'Unavailable' : 'Not connected'}</span></div>
      <div className="fi-information-box"><Lock size={15} /> Sending and AI availability depend on your endpoint settings and backend channel policy.</div>
      {capacityKnown && <p className="fi-small">{channel.allocated} / {channel.endpoint_limit} allocated · {channel.reserved} reserved</p>}
      {denial && <div className="fi-error" role="alert">{denial}</div>}
      {error && <div className="fi-error" role="alert">{error}</div>}
      {recoveryError && <div className="fi-error" role="alert">{recoveryError}<button onClick={() => loadActive()}>Refresh attempts</button></div>}
      {!canManage && <p className="fi-small">You can view this channel. Connection changes require channels:manage.</p>}
      {(channel?.connections || []).map(conn => <div className="fi-account" key={conn.id}><strong>{conn.display_name || title}</strong><small>{label(conn.status)}</small><div className="fi-actions"><button className="fi-refresh-button" disabled={blocked || pending || attempts.length > 0 || conn.status === 'disconnecting'} onClick={() => start(conn.id)}>{conn.status === 'disconnected' ? 'Reconnect' : 'Reauthorize'}</button><button className="fi-refresh-button" disabled={blocked || pending || attempts.length > 0 || ['disconnecting','disconnected'].includes(conn.status) || !Number.isInteger(conn.connection_version)} onClick={() => disconnect(conn)}>Disconnect account</button></div>{(channel.endpoints || []).filter(item => live(item) && item.connection_id === conn.id).map(item => <div className="fi-endpoint" key={item.id}><div><strong>{item.display_name || item.external_endpoint_id || title}</strong><small>{label(item.status)} · Receive {item.receive_enabled ? 'on' : 'off'} · Send {item.send_enabled === true ? 'on' : 'off'} · AI {item.ai_enabled === true ? 'on' : 'off'}</small></div><div className="fi-actions">{['receive_enabled','send_enabled','ai_enabled'].map(field => typeof item[field] === 'boolean' && <button key={field} className="fi-refresh-button" disabled={blocked || pending || attempts.length > 0 || conn.status !== 'connected' || item.status !== 'active' || !Number.isInteger(item.endpoint_version)} onClick={() => changeEndpoint(item, field)}>{item[field] ? 'Disable' : 'Enable'} {field.replace('_enabled','').replace('ai','AI')}</button>)}</div><button className="fi-refresh-button" disabled={blocked || pending || attempts.length > 0 || conn.status === 'disconnecting' || item.status === 'disconnecting' || !Number.isInteger(item.endpoint_version)} onClick={() => disconnect(item, true)}>Disconnect endpoint</button></div>)}</div>)}
      {attempts.filter(item => item.id !== currentId).map(item => <div className="fi-account" key={item.id}><strong>Unfinished {label(item.kind)} setup</strong><small>{label(item.status)}</small><button className="fi-refresh-button" disabled={Boolean(busy)} onClick={() => chooseAttempt(item)}>View setup</button></div>)}
      {attempt && <div className="fi-account" aria-live="polite"><strong>Setup: {label(currentStatus)}</strong>{attempt.step && <small>{label(attempt.step)}</small>}{attempt.error_code && <small>{label(attempt.error_code)}</small>}{pollError && <div className="fi-error">{pollError}<button onClick={() => setReloadKey(value => value + 1)}>Retry status</button><button onClick={() => { clearPrepared(); setAttempt(null); if (returnedId) onDismissReturn(); loadActive(); }}>Close status</button></div>}
        {currentStatus === 'created' && prepared?.id === currentId && type === 'messenger' && <button className="fi-connect-button" disabled={Boolean(busy) || !canManage || Boolean(pollError)} onClick={launchMessenger}>Continue with Facebook</button>}
        {currentStatus === 'created' && prepared?.id === currentId && type === 'instagram' && canManage && !pollError && <button type="button" className="fi-connect-button" onClick={() => openInstagramAuthorization(prepared.url)}>Continue with Facebook for Instagram</button>}
        {currentStatus === 'created' && !prepared && !busy && <small>Waiting for authorization. If the original login is unavailable, cancel and start again.</small>}
        {currentStatus === 'awaiting_asset_selection' && <fieldset className="fi-assets" disabled={Boolean(busy) || !canManage || Boolean(pollError)}><legend>Select one eligible {type === 'messenger' ? 'Page' : 'account'}</legend>{assetError && <p role="alert">{assetError}</p>}{!assets.length && !assetError && <p>No accounts loaded yet.</p>}{assets.map(asset => <label key={asset.account_id}><input type="radio" name={`${type}-asset`} checked={selected === asset.account_id} onChange={() => setSelected(asset.account_id)} disabled={!asset.eligible || asset.account_id !== asset.endpoint_id} /><span><strong>{asset.display_name || asset.account_id}</strong><small>{asset.eligible ? (asset.already_connected_here ? 'Already connected here' : 'Eligible') : label(asset.ineligible_reason || 'Not eligible')}</small></span></label>)}<button className="fi-connect-button" disabled={!assets.some(item => item.eligible && item.account_id === selected && item.account_id === item.endpoint_id)} onClick={() => mutateAttempt('select', () => api.select(currentId, assets.find(item => item.account_id === selected)))}>Confirm account</button><button className="fi-refresh-button" onClick={() => setReloadKey(value => value + 1)}>Refresh accounts</button></fieldset>}
        <div className="fi-actions">{pending && attemptRow?.can_cancel !== false && <button className="fi-refresh-button" disabled={Boolean(busy) || !canManage} onClick={() => mutateAttempt('cancel', () => api.cancel(currentId))}>Cancel setup</button>}{currentStatus === 'failed' && <button className="fi-refresh-button" disabled={Boolean(busy) || !canManage} onClick={() => mutateAttempt('retry', () => api.retry(currentId))}>Retry setup</button>}{terminalSocialAttempt(currentStatus) && <button className="fi-refresh-button" disabled={Boolean(busy)} onClick={() => { clearPrepared(); setAttempt(null); if (returnedId) onDismissReturn(); loadActive(); refreshSummary(); }}>Dismiss</button>}{currentStatus === 'completed' && <Link className="fi-refresh-button" to="/dashboard/chats">Open inbox</Link>}</div>
      </div>}
      <div className="fi-actions"><button className="fi-connect-button" disabled={blocked || pending || attempts.length > 0 || noSlot || !capacityKnown} onClick={() => start()}>{busy ? <><LoaderCircle size={16} className="fi-spin" /> Processing…</> : `Connect ${title}`}</button><button className="fi-refresh-button" disabled={Boolean(busy)} onClick={() => { loadActive(); refreshSummary(); setReloadKey(value => value + 1); }}><RefreshCw size={14} /> Refresh status</button></div>
      {noSlot && <p className="fi-small">No additional connection slot is available.</p>}
    </section>
  );
}

export default function FacebookInstagramPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const [workspace, setWorkspace] = useState(null);
  const [workspaceError, setWorkspaceError] = useState('');
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const generation = useRef(0);
  const returnedId = params.get('attempt_id');
  const denial = params.get('oauth') === 'denied' ? denialText[params.get('reason')] || 'Meta authorization was denied.' : '';
  const toast = useDashboardToast();
  useEffect(() => { if (denial && !returnedId) toast.error('Meta authorization failed', denial); }, [denial, returnedId, toast]);
  useEffect(() => {
    let active = true;
    setWorkspace(null); setSummary(null); setWorkspaceError('');
    getCurrentWorkspace().then(data => {
      if (!active) return;
      const current = data?.workspace || data;
      if (!validUuid(current?.id)) throw new Error('Current workspace is unavailable.');
      const member = user?.workspaces?.find(item => item.id === current.id);
      const permissions = data?.permissions ?? current.permissions ?? member?.permissions;
      // Explicit permissions take precedence. If not supplied, backend remains authoritative.
      const canManage = Array.isArray(permissions) ? permissions.includes('channels:manage') : ['owner','admin'].includes(String(data?.my_role || current.my_role || member?.role || data?.role || current.role || '').toLowerCase());
      setWorkspace({ id: current.id, canManage });
    }).catch(failure => { if (active) setWorkspaceError(socialError(failure)); });
    return () => { active = false; generation.current += 1; };
  }, [user?.id, user?.workspaces, refreshKey]);
  const workspaceId = workspace?.id;
  const refreshSummary = useCallback(async () => {
    if (!workspaceId) return;
    const request = ++generation.current;
    try {
      const data = await channelsApi.summary(undefined, workspaceId);
      if (request !== generation.current) return;
      if (!Array.isArray(data?.channels)) throw new Error('Invalid channel summary.');
      setSummary(data); setSummaryError('');
    } catch (failure) { if (request === generation.current) setSummaryError(socialError(failure)); }
  }, [workspaceId]);
  useEffect(() => {
    if (!workspaceId) return undefined;
    let active = true;
    let timer;
    async function tick() { await refreshSummary(); if (active) timer = window.setTimeout(tick, 5000); }
    tick();
    return () => { active = false; window.clearTimeout(timer); generation.current += 1; };
  }, [workspaceId, refreshSummary]);
  return <main className="fi-page"><button className="fi-back-button" onClick={() => navigate('/dashboard/channels')}><ArrowLeft size={15} /> Back to Channels</button><header className="fi-header"><h1>Facebook &amp; Instagram</h1><p>Connect Messenger and Instagram separately and receive messages in your unified inbox.</p></header>{workspaceError && <div className="fi-error" role="alert">{workspaceError}<button onClick={() => setRefreshKey(value => value + 1)}>Retry</button></div>}{summaryError && <div className="fi-error" role="alert">{summaryError}<button onClick={refreshSummary}>Retry summary</button></div>}{denial && !returnedId && <div className="fi-error" role="alert">{denial}<button onClick={() => setParams({}, { replace: true })}>Dismiss</button></div>}{!workspace && !workspaceError && <p role="status">Checking workspace…</p>}{workspace && <div className="fi-social-grid">{['messenger', 'instagram'].map(type => <SocialCard key={`${workspace.id}-${type}`} type={type} workspaceId={workspace.id} canManage={workspace.canManage} channel={socialChannel(summary, type)} refreshSummary={refreshSummary} summaryError={summaryError} returnedId={type === 'instagram' ? returnedId : null} denial={type === 'instagram' && returnedId ? denial : ''} onDismissReturn={() => setParams({}, { replace: true })} />)}</div>}<p className="fi-security-note"><ShieldCheck size={15} /> Meta credentials are exchanged by the backend. Disconnecting is local; remove the app in Meta separately if desired.</p></main>;
}