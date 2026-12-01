import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AdminPageHeader, AdminStatus } from '../../components/admin/AdminUI';
import { useAdminToast } from '../../components/admin/AdminToastProvider';
import { Modal } from '../../components/dashboard/common/DashboardUI';
import { adminApi } from '../../services/admin/adminApi';
import { adminBusinessApi as api } from '../../services/admin/adminBusinessApi';
import { errorText } from '../../services/profileIdentity.api';
import DeletionReauthNotice from '../../components/shared/DeletionReauthNotice';
import './AdminBusinessPages.css';
import './AdminDeletionRequestsPage.css';

const KEY = 'deletionRequests';
const STATES = ['pending_review','approved','processing','completed','rejected','failed'];
const ALL_STATES = [...STATES,'pending_verification'];
const PAGE_SIZE = 25;
const label = value => value === 'pending_verification' ? 'Action unavailable' : String(value || '—').replaceAll('_', ' ');
const date = value => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleString() : '—';
const name = row => [row?.user?.first_name, row?.user?.last_name].filter(Boolean).join(' ') || '—';
const valid = row => row?.id && ALL_STATES.includes(row.status) && Number.isInteger(row.version);
const queryDate = (value, end = false) => value ? new Date(`${value}T${end ? '23:59:59.999' : '00:00:00'}`).toISOString() : undefined;

export default function AdminDeletionRequestsPage() {
  const toast = useAdminToast();
  const [rows, setRows] = useState([]), [summary, setSummary] = useState(null), [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [summaryError,setSummaryError] = useState('');
  const [search,setSearch] = useState(''), [debounced,setDebounced] = useState(''), [status,setStatus] = useState('');
  const [from,setFrom] = useState(''), [to,setTo] = useState(''), [page,setPage] = useState(1);
  const [detail,setDetail] = useState(null), [detailLoading,setDetailLoading] = useState(false), [detailError,setDetailError] = useState('');
  const [decision,setDecision] = useState(''), [reason,setReason] = useState(''), [busy,setBusy] = useState(false);
  const [reauth,setReauth] = useState(false);
  const listController = useRef(null), detailController = useRef(null), lock = useRef(false), retry = useRef(null);
  useEffect(() => { const timer = setTimeout(() => { setDebounced(search.trim()); setPage(1); },300); return () => clearTimeout(timer); },[search]);
  const reload = useCallback(async (silent = false) => {
    listController.current?.abort(); const controller = new AbortController(); listController.current = controller;
    if (!silent) setLoading(true); setError(''); setSummaryError('');
    if (from && to && from > to) { setRows([]); setTotal(0); setLoading(false); setError('Start date must not be after end date.'); return; }
    const query = { search:debounced,status,date_from:queryDate(from),date_to:queryDate(to,true),page,page_size:PAGE_SIZE };
    const results = await Promise.allSettled([
      Promise.resolve().then(() => api.request(KEY,{query,signal:controller.signal})),
      Promise.resolve().then(() => api.request(KEY,{segments:['summary'],signal:controller.signal}))
    ]);
    if (controller.signal.aborted) return;
    const [list,counts] = results;
    if (list.status === 'fulfilled' && Array.isArray(list.value?.items) && list.value.items.every(valid) && Number.isInteger(list.value.total)) {
      setRows(list.value.items.filter(row => row.source !== 'admin_direct')); setTotal(list.value.total);
      const lastPage = Math.max(1, Math.ceil(list.value.total / PAGE_SIZE));
      if (page > lastPage) setPage(lastPage);
    } else { setRows([]); setTotal(0); setError(list.status === 'rejected' ? errorText(list.reason) : 'Invalid deletion list response.'); }
    if (counts.status === 'fulfilled' && Number.isInteger(counts.value?.total)) setSummary(counts.value);
    else { setSummary(null); setSummaryError(counts.status === 'rejected' ? errorText(counts.reason) : 'Invalid summary response.'); }
    setLoading(false);
  },[debounced,status,from,to,page]);
  useEffect(() => { reload(); return () => listController.current?.abort(); },[reload]);
  useEffect(() => () => detailController.current?.abort(),[]);
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible' && !lock.current) reload(true); },30000);
    return () => clearInterval(timer);
  },[reload]);
  const loadDetail = useCallback(async (id, keep = false, silent = false, tracked = null) => {
    detailController.current?.abort(); const controller = new AbortController(); detailController.current = controller;
    if (!keep) { setDetail({id}); setDecision(''); setReason(''); setReauth(false); retry.current = null; } else if (!silent) { setDetail(old => ({ ...old, allowed_actions: [] })); }
    if (!silent) { setDetailLoading(true); setDetailError(''); }
    try { const value = await api.request(KEY,{segments:[id],signal:controller.signal}); if (!valid(value) || value.id !== id || !Array.isArray(value.allowed_actions)) throw new Error('Invalid deletion detail response.'); if (!controller.signal.aborted) { setDetail({ ...value, user_id: value.user_id ?? value.user?.id ?? tracked?.user_id }); if (silent) setDetailError(''); } }
    catch (err) {
      if (controller.signal.aborted) return;
      // Approved requests may disappear because the user row and request are deleted.
      // A request 404 alone is not proof of account deletion.
      const userId = tracked?.user?.id ?? tracked?.user_id;
      if (err?.status === 404 && userId && ['approved', 'processing'].includes(tracked?.status)) {
        try { await adminApi.get('users', userId, { signal: controller.signal }); }
        catch (userError) {
          if (controller.signal.aborted) return;
          if (userError?.status === 404 && userError?.code === 'USER_404') {
            setDetail(old => old?.id === id ? { ...old, status: 'completed', allowed_actions: [] } : old);
            setDetailError('');
            toast.success('Deletion completed', 'The backend confirmed the user no longer exists.');
            await reload(true);
            return;
          }
        }
      }
      if (!controller.signal.aborted) { setDetailError(errorText(err)); setDetail(old => old?.id === id ? { ...old, allowed_actions: [] } : old); }
    }
    finally { if (!controller.signal.aborted) setDetailLoading(false); }
  },[reload,toast]);
  const detailId = detail?.id;
  const trackedUserId = detail?.user?.id ?? detail?.user_id;
  const trackedStatus = detail?.status;
  useEffect(() => {
    if (!detailId || decision || busy || trackedStatus === 'completed') return;
    const timer = setInterval(() => { if (document.visibilityState === 'visible' && !lock.current) loadDetail(detailId,true,true,{user_id:trackedUserId,status:trackedStatus}); }, 10000);
    return () => clearInterval(timer);
  },[detailId,decision,busy,loadDetail,trackedUserId,trackedStatus]);
  const close = () => { if (lock.current) return; if (decision) { setDecision(''); setReauth(false); setDetailError(''); return; } detailController.current?.abort(); setDetail(null); };
  const allowed = action => !detailLoading && detail?.status !== 'pending_verification' && detail?.allowed_actions?.includes(action);
  const submit = async () => {
    if (lock.current || reauth || !allowed(decision)) return;
    if (decision === 'reject' && (reason.trim().length < 5 || reason.trim().length > 1000)) { setDetailError('Rejection reason must be 5–1000 characters.'); return; }
    const body = decision === 'approve' ? { version:detail.version } : { version:detail.version, rejection_reason:reason.trim() };
    const signature = JSON.stringify([detail.id, decision, body]);
    if (retry.current?.signature !== signature) retry.current = {signature,key:crypto.randomUUID()};
    body.idempotency_key = retry.current.key;
    lock.current = true; setBusy(true); setDetailError('');
    const toastId = toast.loading(decision === 'approve' ? 'Approving request' : 'Rejecting request','Waiting for server confirmation…');
    try {
      const value = await api.request(KEY,{method:'POST',segments:[detail.id,decision],body});
      if (!valid(value) || value.id !== detail.id || !(decision === 'approve' ? ['approved', 'processing', 'completed'].includes(value.status) : value.status === 'rejected') || !Array.isArray(value.allowed_actions)) throw new Error('Decision was not confirmed. Refresh before retrying.');
      setDetail({ ...value, user_id: value.user_id ?? detail.user?.id ?? detail.user_id }); setDecision(''); setReason(''); setReauth(false); retry.current = null;
      toast.success(decision === 'approve' ? 'Request approved' : 'Request rejected',decision === 'approve' ? 'Background deletion has been accepted; completion is not yet confirmed.' : 'The server confirmed rejection.');
      await reload();
    } catch (err) {
      const message = errorText(err); setReauth(err.code === 'AUTH_401_REAUTH_REQUIRED'); toast.error('Decision failed',message);
      if (['DELETION_409_STALE','DELETION_409_STATE'].includes(err.code)) { setDecision(''); retry.current = null; await loadDetail(detail.id,true); }
      setDetailError(message);
    } finally { toast.dismiss(toastId); lock.current = false; setBusy(false); }
  };
  const pages = Math.max(1,Math.ceil(total/PAGE_SIZE));
  const changeFilter = setter => e => { setter(e.target.value); setPage(1); };
  return <div className="bb-own-page bb-deletion-page">
    <AdminPageHeader title="Account Deletion Requests" eyebrow="PLATFORM / USERS" description="Review account deletion requests and track backend execution."><button type="button" className="bb-admin-btn bb-admin-btn-light" onClick={() => reload()} disabled={loading}><RefreshCw size={15}/> Refresh</button></AdminPageHeader>
    <div className="bb-own-grid bb-deletion-metrics">{['total',...STATES].map(key => <section key={key} className="bb-own-card bb-own-metric"><div className="bb-own-card-content"><small>{label(key)}</small><strong>{summary?.[key] ?? '—'}</strong></div></section>)}</div>
    {summaryError && <p role="alert" className="bb-own-error">{summaryError}</p>}
    <section className="dp-panel bb-admin-panel bb-own-card"><div className="bb-own-card-content"><h2>Requests</h2><div className="bb-own-grid">
      <label className="bb-own-field">Search<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name, email or request ID"/></label>
      <label className="bb-own-field">Status<select value={status} onChange={changeFilter(setStatus)}><option value="">All statuses</option>{STATES.map(value=><option key={value} value={value}>{label(value)}</option>)}</select></label>
      <label className="bb-own-field">From<input type="date" value={from} onChange={changeFilter(setFrom)}/></label><label className="bb-own-field">To<input type="date" value={to} onChange={changeFilter(setTo)}/></label>
    </div>{loading && <p role="status">Loading requests…</p>}{error && <p className="bb-own-error" role="alert">{error}</p>}
    {!loading && !error && <div className="bb-own-table"><table><thead><tr><th>User</th><th>Reason</th><th>Requested</th><th>Source</th><th>Status</th><th>Action</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td><strong>{name(row)}</strong><div>{row.user?.email || '—'}</div></td><td className="bb-deletion-reason">{row.reason ?? '—'}</td><td>{date(row.requested_at)}</td><td>{row.source === 'admin_direct' ? 'Admin direct' : row.source === 'user_request' ? 'User request' : '—'}</td><td><AdminStatus value={label(row.status)}/></td><td><button type="button" className="bb-admin-btn bb-admin-btn-light" onClick={()=>loadDetail(row.id)}>View details</button></td></tr>)}{!rows.length && <tr><td colSpan={6}>No matching requests.</td></tr>}</tbody></table></div>}
    <div className="bb-own-actions"><button type="button" className="bb-admin-btn bb-admin-btn-light" disabled={loading || page<=1} onClick={()=>setPage(v=>v-1)}>Previous</button><span>Page {page} of {pages}</span><button type="button" className="bb-admin-btn bb-admin-btn-light" disabled={loading || page>=pages} onClick={()=>setPage(v=>v+1)}>Next</button></div></div></section>
    {detail && <Modal title={decision ? `${decision === 'approve' ? 'Approve' : 'Reject'} deletion request?` : 'Deletion request details'} onClose={close} error={detailError} footer={<><button type="button" className="bb-admin-btn bb-admin-btn-light" onClick={close} disabled={busy}>{decision?'Cancel':'Close'}</button>{decision ? <button type="button" className="bb-admin-btn bb-admin-btn-primary" disabled={busy || detailLoading || reauth || !allowed(decision)} onClick={submit}>{busy?'Saving…':'Confirm'}</button> : <>{allowed('reject') && <button type="button" className="bb-admin-btn bb-admin-btn-light" onClick={()=>{detailController.current?.abort();setReauth(false);setDecision('reject');}}>Reject</button>}{allowed('approve') && <button type="button" className="bb-admin-btn bb-admin-btn-primary" onClick={()=>{detailController.current?.abort();setReauth(false);setDecision('approve');}}>Approve</button>}</>}</>}>
      <div className="bb-deletion-detail">
        {detailLoading ? <p>Loading detail…</p> : detail.status ? <>
          <div className="bb-deletion-person-card"><small>Requested by</small><strong>{name(detail)}</strong><span>{detail.user?.email || '—'}</span>{detail.source === 'admin_direct' && <small>Initiated directly by Superadmin</small>}</div>
          <dl>{[['Status',label(detail.status)],['Requested',date(detail.requested_at)],...(detail.reviewed_at ? [['Reviewed',date(detail.reviewed_at)]] : []),...(detail.status === 'completed' && detail.completed_at ? [['Completed',date(detail.completed_at)]] : []),...(detail.status === 'failed' ? [['Execution', 'Deletion could not be completed. Check backend logs.']] : [])].map(([title,value])=><div key={title}><dt>{title}</dt><dd>{value}</dd></div>)}</dl>
          {detail.reason && <><strong>{detail.source === 'admin_direct' ? 'Admin deletion reason' : 'User deletion reason'}</strong><p className="bb-deletion-reason">{detail.reason}</p></>}
          {detail.status === 'rejected' && detail.rejection_reason && <><strong>Rejection reason</strong><p className="bb-deletion-reason">{detail.rejection_reason}</p></>}
          {detail.status === 'approved' && <p className="bb-deletion-info">Deletion is queued. The account has not been confirmed deleted yet.</p>}
          {detail.status === 'processing' && <p className="bb-deletion-info">Deletion is being processed.</p>}
          {detail.status === 'completed' && <p className="bb-deletion-info">Deletion completed. The account was permanently removed by the backend.</p>}
          {decision === 'approve' && <p>Are you sure you want to approve this deletion request? Approval starts permanent background deletion.</p>}
          {decision === 'reject' && <label className="bb-own-field">Rejection reason (required)<textarea minLength={5} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/></label>}
          {reauth && <DeletionReauthNotice/>}
        </> : <p>Request details are unavailable.</p>}
      </div>
    </Modal>}
  </div>;
}