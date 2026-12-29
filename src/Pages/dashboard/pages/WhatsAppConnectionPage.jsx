import './WhatsAppConnectionPage.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Check, CheckCircle2, LoaderCircle, LockKeyhole, QrCode, RefreshCw, Smartphone } from 'lucide-react';
import { channelsApi, getWhatsAppChannel } from '../../../services/dashboard/channels.api';
import { whatsappConnectionApi, terminalAttempt, activeAttempt } from '../../../services/dashboard/whatsapp-connection.api';
import { prepareMetaSdk, launchEmbeddedSignup } from '../../../services/dashboard/meta-sdk';
import { getCurrentWorkspace } from '../../../services/apiClient';
import { useAuth } from '../../../context/AuthContext';
import { useDashboardToast } from '../../../components/dashboard/common/DashboardToastProvider';

const statusText = value => String(value || 'unknown').replaceAll('_', ' ');
const live = item => item.status !== 'disconnected';
const connectionChanged = () => window.dispatchEvent(new Event('bellbee:channels-changed'));
const validId = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ''));
const capacityKnown = channel => ['endpoint_limit', 'allocated', 'reserved'].every(key => Number.isInteger(channel?.[key]) && channel[key] >= 0);
const available = channel => capacityKnown(channel) && channel.endpoint_limit > channel.allocated + channel.reserved;
const processingAttempt = item => activeAttempt(item.status) && item.status !== 'created';
const createdExpiry = items => {
  const times = items.filter(item => item.status === 'created').map(item => Date.parse(item.expires_at)).filter(Number.isFinite);
  return times.length ? Math.min(...times) : null;
};

async function allPages(fetchPage, query = {}, validate) {
  let cursor;
  const items = [];
  const seen = new Set();
  do {
    const page = await fetchPage({ ...query, limit: 100, cursor });
    if (!Array.isArray(page?.items) || !('next_cursor' in page) || (page.next_cursor !== null && (typeof page.next_cursor !== 'string' || !page.next_cursor))) throw new Error('The backend returned an invalid paginated response.');
    if (validate && !page.items.every(validate)) throw new Error('The backend returned an invalid onboarding attempt.');
    items.push(...page.items);
    cursor = page.next_cursor;
    if (cursor && seen.has(cursor)) throw new Error('The backend returned a repeated cursor.');
    if (cursor) seen.add(cursor);
  } while (cursor);
  return items;
}
const validRecoveryItem = item => validId(item?.id) && activeAttempt(item.status) && ['new', 'reauthorize'].includes(item.kind) && typeof item.holds_slot === 'boolean' && typeof item.can_cancel === 'boolean';

export default function WhatsAppConnectionPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useDashboardToast();
  const terminalNotices = useRef(new Map());
  const [role, setRole] = useState('');
  const [channel, setChannel] = useState(null);
  const [attempts, setAttempts] = useState([]);
  const [recoveryOk, setRecoveryOk] = useState(false);
  const [recoveryError, setRecoveryError] = useState('');
  const [capacityError, setCapacityError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retryAttempt, setRetryAttempt] = useState(null);
  const [retryPin, setRetryPin] = useState('');
  const [stage, setStage] = useState('');
  const [pollError, setPollError] = useState('');
  const active = useRef(false);
  const generation = useRef(0);
  const lock = useRef(false);
  const session = useRef(null); // Nonce, SDK and OAuth code are memory-only, never persisted.
  const popupCleanup = useRef(null);
  const attemptPanel = useRef(null);
  const canManage = ['owner', 'admin'].includes(role) && user?.is_superadmin !== true;

  const clearLocalSession = useCallback(() => {
    if (session.current) session.current.nonce = null;
    session.current = null;
    popupCleanup.current?.();
    popupCleanup.current = null;
    if (active.current) setStage('');
  }, []);

  // Read discovery first: the server can reconcile expired unused attempts before the
  // authoritative capacity read. A failed list must never be treated as an empty list.
  const refresh = useCallback(async (silent = false, inventory = false, signal) => {
    const current = ++generation.current;
    const isCurrent = () => active.current && current === generation.current && !signal?.aborted;
    if (!silent) setLoading(true);
    let recovered = null;
    let summary = null;
    let discoveryFailure = '';
    let summaryFailure = '';
    try {
      try {
        recovered = await allPages(query => whatsappConnectionApi.listActive(query, signal), {}, validRecoveryItem);
        if (new Set(recovered.map(item => item.id)).size !== recovered.length) throw new Error('Duplicate onboarding attempts returned by the backend.');
      } catch (failure) {
        recovered = null;
        discoveryFailure = failure.message || 'Unable to discover unfinished WhatsApp setups.';
      }
      if (!isCurrent()) return false;
      try {
        const data = await channelsApi.summary(signal);
        summary = getWhatsAppChannel(data);
        if (!capacityKnown(summary)) throw new Error('The backend did not return valid WhatsApp capacity.');
        if (inventory) {
          const [connections, endpoints] = await Promise.all([
            allPages(query => channelsApi.connections(query, signal), { channel_type: 'whatsapp' }),
            allPages(query => channelsApi.endpoints(query, signal), { channel_type: 'whatsapp' }),
          ]);
          summary = { ...summary, connections, endpoints };
        }
      } catch (failure) {
        summary = null;
        summaryFailure = failure.message || 'Unable to load WhatsApp capacity.';
      }
      if (!isCurrent()) return false;
      setRecoveryOk(recovered !== null);
      setRecoveryError(discoveryFailure);
      setCapacityError(summaryFailure);
      setChannel(summary);
      if (recovered !== null) {
        const pending = session.current;
        // A different browser may have cancelled or submitted the same attempt.
        if (pending && !recovered.some(item => item.id === pending.attempt_id && item.status === 'created')) clearLocalSession();
        setAttempts(recovered);
        setPollError('');
      }
      return recovered !== null && summary !== null;
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [clearLocalSession]);

  useEffect(() => {
    active.current = true;
    const controller = new AbortController();
    refresh(false, false, controller.signal);
    return () => {
      active.current = false;
      generation.current += 1;
      controller.abort();
      // Leave the backend attempt discoverable on reload/navigation; never persist the nonce.
      clearLocalSession();
    };
  }, [refresh, clearLocalSession]);

  useEffect(() => {
    let mounted = true;
    setRole('');
    getCurrentWorkspace().then(data => {
      const workspace = data?.workspace || data;
      const membership = user?.workspaces?.find(item => item.id === workspace?.id);
      if (mounted) setRole(String(data?.my_role || workspace?.my_role || membership?.role || data?.role || workspace?.role || user?.workspace_role || user?.role || '').toLowerCase());
    }).catch(() => { if (mounted) setRole(''); });
    return () => { mounted = false; };
  }, [user]);

  const showTerminal = useCallback(result => {
    if (!active.current) return;
    setRetryAttempt(result.status === 'failed' ? result : null);
    setRetryPin('');
    const message = result.status === 'completed' ? 'WhatsApp setup completed.' : `Setup ${statusText(result.status)}${result.error_code ? ` (${result.error_code})` : ''}.`;
    setNotice(message);
    const key = `${result.status}:${result.error_code || ''}`;
    if (terminalNotices.current.get(result.id) === key) return;
    terminalNotices.current.set(result.id, key);
    if (result.status === 'completed' || result.status === 'cancelled') toast.success(message);
    else if (result.status === 'failed') toast.error(message);
    else toast.warning(message);
  }, [toast]);

  // Only poll accepted backend processing; created attempts wait for Facebook or expiry.
  const attemptKey = attempts.map(item => item.id).join(',');
  const processingKey = attempts.filter(processingAttempt).map(item => item.id).join(',');
  const nextCreatedExpiry = createdExpiry(attempts);
  // One authoritative refresh when a created attempt expires. No rapid polling while
  // waiting for Facebook; manual Refresh remains available for changes in another tab.
  useEffect(() => {
    if (!recoveryOk || nextCreatedExpiry === null || busy || loading) return undefined;
    let stopped = false;
    let timer;
    const controller = new AbortController();
    const checkExpiry = async () => {
      if (stopped) return;
      if (lock.current) { timer = setTimeout(checkExpiry, 1000); return; }
      await refresh(true, false, controller.signal);
      if (!stopped && active.current) connectionChanged();
    };
    timer = setTimeout(checkExpiry, Math.min(2147483647, Math.max(0, nextCreatedExpiry - Date.now()) + 250));
    return () => { stopped = true; clearTimeout(timer); controller.abort(); };
  }, [recoveryOk, nextCreatedExpiry, busy, loading, refresh]);
  useEffect(() => {
    if (!recoveryOk || !processingKey || busy || loading) return undefined;
    const ids = processingKey.split(',');
    let stopped = false;
    let timer;
    let cycles = 0;
    const controller = new AbortController();
    const tick = async () => {
      if (stopped) return;
      if (lock.current) { timer = setTimeout(tick, 2000); return; }
      const started = generation.current;
      try {
        const results = await Promise.all(ids.map(id => whatsappConnectionApi.get(id, controller.signal)));
        if (stopped || !active.current || started !== generation.current || lock.current) return;
        if (!results.every((item, index) => item?.id === ids[index] && (terminalAttempt(item.status) || activeAttempt(item.status)))) throw new Error('Invalid attempt status response.');
        const terminal = results.filter(item => terminalAttempt(item.status));
        terminal.forEach(showTerminal);
        // A detail response may omit can_cancel/holds_slot. The collection remains authoritative.
        const changed = results.some(item => {
          const before = attempts.find(old => old.id === item.id);
          return before?.status !== item.status || before?.step !== item.step || before?.error_code !== item.error_code;
        });
        cycles += 1;
        if (changed || terminal.length || cycles % 5 === 0) {
          await refresh(true, false, controller.signal);
          if (active.current && terminal.length) connectionChanged();
        } else setPollError('');
      } catch (failure) {
        if (!stopped && active.current && started === generation.current && !lock.current) {
          if (failure.status === 404) await refresh(true, false, controller.signal);
          else {
            setPollError(failure.message || 'Unable to check onboarding status. Refresh to try again.');
            // Stop on an unsuccessful status read; the user can Refresh to retry.
            stopped = true;
          }
        }
      } finally {
        if (!stopped) timer = setTimeout(tick, 2000);
      }
    };
    timer = setTimeout(tick, 2000);
    return () => { stopped = true; clearTimeout(timer); controller.abort(); };
  }, [processingKey, attempts, recoveryOk, busy, loading, refresh, showTerminal]);

  useEffect(() => {
    if (stage === 'ready') attemptPanel.current?.scrollIntoView({ block: 'nearest' });
  }, [stage]);

  async function cancelAttempt(item, reason = '', internal = false) {
    if (!canManage || lock.current || !item?.id || (!internal && (!recoveryOk || item.can_cancel !== true))) return;
    lock.current = true;
    generation.current += 1;
    setBusy('cancel'); setNotice(''); setError(reason);
    if (session.current?.attempt_id === item.id) clearLocalSession();
    try {
      const result = await whatsappConnectionApi.cancel(item.id);
      if (result?.id !== item.id || !terminalAttempt(result.status)) throw new Error('The backend did not confirm cancellation.');
      showTerminal(result);
    } catch (failure) {
      if (active.current) {
        const message = `${reason ? `${reason} ` : ''}Unable to confirm cancellation: ${failure.message || 'Request failed.'}`;
        setError(message); toast.error('Cancellation failed', message);
      }
    } finally {
      if (active.current) { await refresh(true); connectionChanged(); }
      lock.current = false;
      if (active.current) setBusy('');
    }
  }

  async function start(kind = 'new', target = null) {
    if (!canManage || lock.current || session.current || !recoveryOk || attempts.length || !channel || loading || pollError || reservationMismatch) return;
    if (kind === 'new' && !available(channel)) { setError('No available WhatsApp number slots.'); return; }
    if (!/^v\d+\.\d+$/.test(process.env.REACT_APP_META_GRAPH_API_VERSION || '')) { setError('Meta SDK version is not configured. Contact your administrator.'); return; }
    lock.current = true;
    generation.current += 1;
    setRetryAttempt(null); setRetryPin('');
    setBusy('start'); setError(''); setNotice(''); setPollError('');
    let pending;
    try {
      pending = await whatsappConnectionApi.create(kind, target);
      if (!active.current) return; // A later visit discovers the backend attempt.
      if (!validId(pending?.attempt_id) || pending.status !== 'created') throw new Error('The backend returned an invalid onboarding attempt.');
      session.current = pending;
      if (!pending.nonce || !pending.app_id || !pending.config_id) throw new Error('The backend did not return all required Meta authorization fields.');
      const FB = await prepareMetaSdk(pending.app_id);
      if (!active.current || session.current !== pending) return;
      pending.FB = FB;
      setStage('ready');
      toast.success('WhatsApp setup prepared', 'Continue with Meta to authorize your account.');
    } catch (failure) {
      if (active.current) { const message = failure.message || 'Unable to prepare Meta authorization.'; setError(message); toast.error('WhatsApp setup failed', message); }
      if (active.current && validId(pending?.attempt_id) && pending.status === 'created') {
        clearLocalSession();
        try { showTerminal(await whatsappConnectionApi.cancel(pending.attempt_id)); }
        catch (cancelError) { if (active.current) { const message = `${failure.message} Cancellation failed: ${cancelError.message}`; setError(message); toast.error('Setup cleanup failed', message); } }
      }
    } finally {
      if (active.current) { await refresh(true); connectionChanged(); }
      lock.current = false;
      if (active.current) setBusy('');
    }
  }

  function openMeta(item) {
    const pending = session.current;
    if (!canManage || !recoveryOk || lock.current || !pending?.FB || !pending.nonce || pending.attempt_id !== item.id || item.status !== 'created' || stage !== 'ready' || busy) return;
    if (Number.isFinite(Date.parse(pending.expires_at)) && Date.parse(pending.expires_at) <= Date.now()) {
      cancelAttempt(item, 'The authorization attempt has expired. Please start again.', true); return;
    }
    setStage('popup'); setError(''); setNotice('');
    try {
      // Keep FB.login synchronous within the user click; do not await before launching.
      popupCleanup.current = launchEmbeddedSignup(pending.FB, pending.config_id, async payload => {
        if (!active.current || session.current !== pending || lock.current) return;
        lock.current = true;
        generation.current += 1;
        setStage('submitting'); setBusy('complete'); setNotice('');
        const nonce = pending.nonce;
        pending.nonce = null;
        try {
          const result = await whatsappConnectionApi.complete(pending.attempt_id, { nonce, ...payload });
          if (terminalAttempt(result.status)) showTerminal(result);
          else if (active.current) toast.success('Authorization submitted', 'Waiting for backend provisioning.');
        } catch (failure) {
          if (active.current) { const message = `${failure.message || 'Unable to confirm authorization.'} The one-time authorization will not be replayed. Check the backend status before starting again.`; setError(message); toast.error('Authorization failed', message); }
        } finally {
          clearLocalSession();
          if (active.current) { await refresh(true); connectionChanged(); }
          lock.current = false;
          if (active.current) setBusy('');
        }
      }, reason => {
        if (active.current && session.current === pending) cancelAttempt(item, reason, true);
      }, message => {
        if (active.current && session.current === pending) setNotice(message);
      });
    } catch (failure) {
      toast.error('Unable to launch Facebook', failure.message || 'Unknown SDK error.');
      cancelAttempt(item, `Unable to launch Facebook: ${failure.message || 'Unknown SDK error.'}`, true);
    }
  }

  async function mutate(action, confirmText, success = 'WhatsApp settings updated') {
    if (disabled || lock.current) return;
    if (confirmText && !window.confirm(confirmText)) return;
    lock.current = true; generation.current += 1;
    setBusy('mutation'); setError(''); setNotice('');
    try {
      await action();
      if (active.current) { setNotice('Request accepted. Refreshing status…'); toast.success(success, 'Request accepted. Refreshing status…'); }
    } catch (failure) {
      if (active.current) { const message = failure.code === 'CHANNEL_409_VERSION' ? 'Status changed on the server. Review the refreshed data before trying again.' : failure.message || 'Request failed.'; setError(message); toast.error('WhatsApp update failed', message); }
    } finally {
      if (active.current) { await refresh(true); connectionChanged(); }
      lock.current = false;
      if (active.current) setBusy('');
    }
  }
  async function refreshRecord(key, id) {
    if (lock.current || busy || loading || stage) return;
    lock.current = true; generation.current += 1; setBusy('details'); setError('');
    try {
      const item = await (key === 'connections' ? channelsApi.connection(id) : channelsApi.endpoint(id));
      if (active.current) { setChannel(previous => previous ? { ...previous, [key]: (previous[key] || []).map(record => record.id === id ? item : record) } : previous); toast.success('WhatsApp details refreshed'); }
    } catch (failure) { if (active.current) { setError(failure.message); toast.error('Unable to refresh details', failure.message); } }
    finally { lock.current = false; if (active.current) setBusy(''); }
  }
  const connections = (channel?.connections || []).filter(live);
  const endpoints = (channel?.endpoints || []).filter(live);
  const limit = channel?.endpoint_limit;
  const canAdd = available(channel);
  const reservationMismatch = recoveryOk && capacityKnown(channel) && channel.reserved !== attempts.filter(item => item.holds_slot).length;
  const disabled = !canManage || Boolean(busy || stage || loading || pollError) || !channel || !recoveryOk || attempts.length > 0 || reservationMismatch;
  const disconnecting = connections.some(item => item.status === 'disconnecting');
  useEffect(() => {
    if (!disconnecting || busy || stage || loading || attemptKey) return undefined;
    let stopped = false; let timer;
    const controller = new AbortController();
    const tick = async () => {
      if (!lock.current) await refresh(true, false, controller.signal);
      if (!stopped) { connectionChanged(); timer = setTimeout(tick, 2500); }
    };
    timer = setTimeout(tick, 2500);
    return () => { stopped = true; clearTimeout(timer); controller.abort(); };
  }, [disconnecting, busy, stage, loading, attemptKey, refresh]);

  async function retryFailed() {
    if (!retryAttempt || !canManage || lock.current || attempts.length || (retryPin && retryPin.length !== 6)) return;
    lock.current = true; generation.current += 1; setBusy("retry"); setError("");
    const item = retryAttempt;
    try {
      const next = await whatsappConnectionApi.retry(item.id, retryPin);
      if (!active.current) return;
      if (next?.id !== item.id) throw new Error("Refresh setup status before retrying.");
      setRetryAttempt(null);
      terminalNotices.current.delete(item.id);
      if (terminalAttempt(next.status)) showTerminal(next);
      else { setNotice("Retry accepted. Waiting for backend provisioning."); toast.success('Retry accepted', 'Waiting for backend provisioning.'); }
    } catch (e) { if (active.current) { setError(e.message); toast.error('Retry failed', e.message); } }
    finally {
      lock.current = false;
      if (active.current) { setRetryPin(""); await refresh(true); setBusy(""); connectionChanged(); }
    }
  }
  const manualRefresh = async () => {
    if (lock.current || busy || loading) return;
    setError(''); setPollError('');
    const ok = await refresh(false, true);
    if (active.current) { if (ok) toast.success('WhatsApp status refreshed'); else toast.error('Unable to refresh WhatsApp status', 'Review the connection details and try again.'); }
  };
  return (
    <div className="wac-page">
      <button className="wac-back-button" type="button" onClick={() => navigate('/dashboard/channels')}><ArrowLeft size={15} /> Back to Channels</button>
      <header className="wac-page-header">
        <h1>Connect WhatsApp</h1><p>Manage your official WhatsApp Business connection.</p>
        <button type="button" className="wac-refresh-status" disabled={loading || Boolean(busy)} onClick={manualRefresh}><RefreshCw size={14} /> Refresh status</button>
      </header>
      {error && <div className="wac-error" role="alert">{error}</div>}
      {notice && stage !== 'popup' && <div className="wac-security-detail" role="status">{notice}</div>}
      {retryAttempt && canManage && !attempts.length && <section className="wac-connected-panel wac-manage-panel"><h2>Retry failed WhatsApp setup</h2><p>{retryAttempt.error_code || "Setup failed."}</p><label>Two-step verification PIN (if required)<input type="password" autoComplete="off" inputMode="numeric" maxLength={6} value={retryPin} onChange={e => setRetryPin(e.target.value.replace(/\D/g, ""))}/></label><div className="wac-control-row"><button className="wac-secondary-button" disabled={Boolean(busy || loading || !recoveryOk || (retryPin && retryPin.length !== 6))} onClick={retryFailed}>Retry setup</button><button className="wac-secondary-button" disabled={Boolean(busy)} onClick={() => { setRetryAttempt(null); setRetryPin(""); }}>Dismiss</button></div></section>}
      {loading && <div className="wac-loading" role="status"><LoaderCircle size={16} className="wac-spin" /> Checking WhatsApp connection and unfinished setups…</div>}
      {(recoveryError || capacityError || pollError) && <section className="wac-connected-panel wac-manage-panel" role="alert">
        <h2>Unable to verify WhatsApp setup</h2>
        {recoveryError && <p>Setup recovery: {recoveryError}</p>}
        {capacityError && <p>Capacity: {capacityError}</p>}
        {pollError && <p>Setup status: {pollError}</p>}
        <p>Refresh status before starting a new setup. No capacity is assumed.</p>
        <div className="wac-control-row"><button type="button" className="wac-secondary-button" disabled={Boolean(busy || loading)} onClick={manualRefresh}><RefreshCw size={14} /> Refresh status</button></div>
      </section>}
      {channel && <section className="wac-connected-panel wac-manage-panel">
        <div className="wac-connected-heading"><span className="wac-connected-icon"><CheckCircle2 size={22} /></span><div><h2>WhatsApp capacity</h2><p>Access is managed by your workspace entitlement.</p></div></div>
        <div className="wac-connected-grid">{[['Number limit', limit], ['Allocated', channel.allocated], ['Reserved', channel.reserved]].map(([label, value]) => <div key={label}><small>{label}</small><strong>{value ?? '—'}</strong></div>)}</div>
        {limit === 0 && <p className="wac-config-note">WhatsApp is not enabled for this workspace. Contact support.</p>}
        {!canManage && <p className="wac-config-note">Only workspace owners and admins can manage connections.</p>}
      </section>}
      {reservationMismatch && <section className="wac-connected-panel wac-manage-panel" role="alert">
        <h2>WhatsApp capacity needs verification</h2>
        <p>The reserved capacity does not match the active setups returned by the backend. Refresh status. If the difference remains, contact support so the reservation can be reconciled safely.</p>
        <div className="wac-control-row"><button type="button" className="wac-secondary-button" disabled={Boolean(busy || loading)} onClick={manualRefresh}>Refresh status</button></div>
      </section>}
      {attempts.length > 0 && <section className="wac-connected-panel wac-manage-panel" ref={attemptPanel} aria-label="Unfinished WhatsApp setups">
        <h2>Unfinished WhatsApp setup</h2>
        <p>We found {attempts.length === 1 ? 'an unfinished setup' : `${attempts.length} unfinished setups`} for this workspace. Your setup is recovered automatically.</p>
        {attempts.map(item => {
          const local = session.current?.attempt_id === item.id;
          const currentStage = local ? stage : '';
          const canContinue = local && Boolean(session.current?.nonce && session.current?.FB) && currentStage === 'ready';
          const created = item.status === 'created';
          const lostNonce = created && !local;
          const processing = !created || currentStage === 'submitting';
          const canCancel = canManage && recoveryOk && item.can_cancel === true && currentStage !== 'submitting';
          return <div className="wac-recovery-item" key={item.id} aria-live="polite">
            <div className="wac-recovery-heading"><h3>{item.kind === 'reauthorize' ? 'Reconnect WhatsApp' : 'Connect WhatsApp number'}</h3><span className="wac-connected-badge wac-status-neutral">{statusText(item.status)}</span></div>
            {item.step && <p>Step: {statusText(item.step)}</p>}
            {created && item.expires_at && <p>Authorization expires: {new Date(item.expires_at).toLocaleString()}</p>}
            {item.error_code && <p role="alert">{item.error_code}</p>}
            {lostNonce && <p>Your previous authorization session is no longer available. Cancel this setup, then {item.kind === 'reauthorize' ? 'reauthorize the existing account' : 'connect WhatsApp again'} to start a fresh authorization.</p>}
            {canContinue && <p>Continue with Facebook to authorize your WhatsApp Business number.</p>}
            {currentStage === 'popup' && <p>{notice || 'Complete setup in the Facebook popup. If it did not open, cancel setup and try again.'}</p>}
            {processing && <p className="wac-recovery-progress"><LoaderCircle size={14} className="wac-spin" /> {currentStage === 'submitting' ? 'Submitting authorization…' : 'Waiting for backend provisioning. Do not start another setup.'}</p>}
            {!canManage && <p>Ask a workspace owner or admin to manage this setup.</p>}
            {canManage && recoveryOk && !canCancel && currentStage !== 'submitting' && <p>Cancellation is not available in the current backend state.</p>}
            <div className="wac-control-row">
              {canContinue && <button type="button" className="wac-primary-button" disabled={!canManage || !recoveryOk || Boolean(busy || loading || pollError)} onClick={() => openMeta(item)}>Continue with Facebook</button>}
              {canCancel && <button type="button" className="wac-secondary-button" disabled={Boolean(busy || loading)} onClick={() => cancelAttempt(item)}>{lostNonce ? 'Cancel setup to restart' : 'Cancel setup'}</button>}
            </div>
          </div>;
        })}
      </section>}
      {connections.map(conn => <section className="wac-connected-panel wac-manage-panel" key={conn.id}>
        <div className="wac-connected-heading"><span className="wac-connected-icon"><Smartphone size={22} /></span><div><h2>{conn.display_name || 'WhatsApp Business account'}</h2><p>{conn.external_account_id}</p></div><span className={`wac-connected-badge ${conn.status !== 'connected' ? 'wac-status-neutral' : ''}`}>{statusText(conn.status)}</span></div>
        <div className="wac-connected-grid"><div><small>Provider</small><strong>{conn.provider}</strong></div><div><small>Webhook subscribed</small><strong>{conn.webhook_subscribed ? 'Yes' : 'No'}</strong></div><div><small>Status reason</small><strong>{conn.status_reason || '—'}</strong></div></div>
        <div className="wac-control-row">
          <button type="button" className="wac-secondary-button" disabled={Boolean(busy || stage || loading)} onClick={() => refreshRecord('connections', conn.id)}>Refresh account</button>
          <button type="button" className="wac-secondary-button" disabled={disabled || conn.status === 'disconnecting'} onClick={() => start('reauthorize', conn.id)}>Reauthorize</button>
          <button type="button" className="wac-secondary-button" disabled={disabled || conn.status === 'disconnecting'} onClick={() => mutate(() => channelsApi.disconnectConnection(conn.id, conn.connection_version), 'Disconnect this WhatsApp Business account and its numbers?', 'Account disconnection requested')}>Disconnect account</button>
        </div>
        {endpoints.filter(item => item.connection_id === conn.id).map(item => <div className="wac-endpoint" key={item.id}>
          <h3>{item.display_name || item.address_e164 || 'WhatsApp number'}</h3><p>{item.address_e164} · {statusText(item.status)}</p>
          <div className="wac-connected-grid"><div><small>Number ID</small><strong>{item.external_endpoint_id}</strong></div><div><small>Slot allocated</small><strong>{item.slot_allocated ? 'Yes' : 'No'}</strong></div><div><small>AI</small><strong>{item.ai_enabled ? 'Enabled' : 'Disabled'}</strong></div></div>
          <div className="wac-control-row">
            <label><input type="checkbox" checked={item.receive_enabled === true} disabled={disabled || item.status !== 'active' || conn.status !== 'connected'} onChange={e => mutate(() => channelsApi.update(item.id, item.endpoint_version, { receive_enabled: e.target.checked }))} /> Receive messages</label>
            <label><input type="checkbox" checked={item.send_enabled === true} disabled={disabled || item.status !== 'active' || conn.status !== 'connected'} onChange={e => mutate(() => channelsApi.update(item.id, item.endpoint_version, { send_enabled: e.target.checked }))} /> Send messages</label>
          </div>
          <div className="wac-control-row">
            <button type="button" className="wac-primary-button" disabled={disabled || item.status !== 'active' || conn.status !== 'connected'} onClick={() => mutate(() => channelsApi.ai(item.id, item.endpoint_version, !item.ai_enabled), `${item.ai_enabled ? 'Deactivate' : 'Activate'} AI for this number?`)}>{item.ai_enabled ? 'Deactivate AI' : 'Activate AI'}</button>
            <button type="button" className="wac-secondary-button" disabled={disabled || conn.status === 'disconnecting'} onClick={() => mutate(() => channelsApi.disconnectEndpoint(item.id, item.endpoint_version), 'Disconnect this WhatsApp number?', 'Number disconnection requested')}>Disconnect number</button>
            <button type="button" className="wac-secondary-button" disabled={Boolean(busy || stage || loading)} onClick={() => refreshRecord('endpoints', item.id)}>Refresh number</button>
            <button type="button" className="wac-secondary-button" onClick={() => navigate(`/dashboard/templates?endpoint_id=${encodeURIComponent(item.id)}`)}>View templates</button>
          </div>
        </div>)}
      </section>)}
      <h2 className="wac-section-title">Connection methods</h2>
      <div className="wac-method-grid">
        <section className="wac-meta-card"><div className="wac-meta-top"><div className="wac-badges"><span className="wac-recommended">Recommended</span><span className="wac-official">Official Meta API</span></div><h2>Meta Cloud API</h2><p className="wac-meta-description">Connect your WhatsApp Business number through Meta's secure authorization.</p><div className="wac-benefits"><div><Check size={17} /><span>Official Meta integration</span></div><div><Check size={17} /><span>Manage AI and messaging permissions</span></div><div><Check size={17} /><span>No manual API key entry</span></div></div></div><div className="wac-meta-divider" /><div className="wac-meta-actions"><div className="wac-facebook-logo">f</div><h3>Connect with Meta</h3><p>Choose an eligible number during Meta setup.</p><button className="wac-primary-button" type="button" disabled={disabled || !canAdd} onClick={() => start()}><Smartphone size={17} />{busy === 'start' ? 'Preparing…' : 'Connect WhatsApp number'}</button>{channel && canAdd && (attempts.length > 0 || !recoveryOk || reservationMismatch) && <small>Finish or cancel the existing setup, or refresh status before connecting.</small>}{channel && !canAdd && <small>{channel.reserved > 0 ? 'A slot is reserved. Review the recovered setup or refresh status.' : 'No available WhatsApp number slots.'}</small>}</div></section>
        <section className="wac-qr-card"><div className="wac-qr-heading"><QrCode size={20} /><h3>Bellbee QR</h3></div><p className="wac-qr-description">QR pairing is not supported by the current backend integration.</p><button className="wac-generate-button" type="button" disabled>Unavailable</button></section>
      </div>
      <div className="wac-security-note"><LockKeyhole size={16} /><span>Meta credentials and webhook verification are managed securely by the backend.</span></div>
    </div>
  );
}