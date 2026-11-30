import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, UserRound } from 'lucide-react';
import { AdminPageHeader, AdminStatus } from '../../components/admin/AdminUI';
import { useAdminToast } from '../../components/admin/AdminToastProvider';
import { Modal } from '../../components/dashboard/common/DashboardUI';
import { adminBusinessApi as api } from '../../services/admin/adminBusinessApi';
import './AdminBusinessPages.css';
import './AdminDeletionRequestsPage.css';

const KEY = 'deletionRequests';
const idOf = row => row?.id ?? row?.request_id;
const userOf = row => row?.user || {};
const nameOf = row => [userOf(row).first_name ?? row?.first_name, userOf(row).last_name ?? row?.last_name].filter(Boolean).join(' ') || userOf(row).full_name || row?.full_name || '—';
const emailOf = row => userOf(row).email || row?.email || '—';
const displayDate = value => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleString() : '—';
const isVerified = row => row?.identity_verified === true || row?.verification_status === 'verified';
const canReview = row => ['pending', 'pending_review'].includes(row?.status) && isVerified(row);
const unwrap = data => data?.request ?? data;
const avatarOf = row => { try { const url = new URL(userOf(row).avatar_url || row?.avatar_url); return url.protocol === 'https:' ? url.href : ''; } catch { return ''; } };
function RequestAvatar({ row }) {
  const src = avatarOf(row);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return <span className="bb-deletion-avatar">{src && !failed ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : <UserRound size={24}/>}</span>;
}

export default function AdminDeletionRequestsPage() {
  const toast = useAdminToast();
  const configured = api.configured(KEY);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [decision, setDecision] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const listController = useRef(null);
  const detailController = useRef(null);

  const reload = useCallback(async () => {
    listController.current?.abort();
    const controller = new AbortController();
    listController.current = controller;
    setLoading(true);
    setError('');
    if (!api.configured(KEY)) { setRows([]); setError('Backend endpoint not configured.'); setLoading(false); return; }
    try {
      const data = await api.request(KEY, { signal: controller.signal });
      const list = Array.isArray(data) ? data : data?.requests ?? data?.items;
      if (!Array.isArray(list)) throw new Error('Invalid deletion requests response.');
      if (!controller.signal.aborted) setRows(list);
    } catch (err) {
      if (!controller.signal.aborted) { setRows([]); setError(err.message); }
    } finally { if (!controller.signal.aborted) setLoading(false); }
  }, []);
  useEffect(() => {
    reload();
    return () => { listController.current?.abort(); detailController.current?.abort(); };
  }, [reload]);

  const openDetails = async row => {
    const id = idOf(row);
    if (id == null || lock.current) return;
    detailController.current?.abort();
    const controller = new AbortController();
    detailController.current = controller;
    setDetail(row);
    setDetailLoading(true);
    setDetailError('');
    setDecision('');
    setRejectReason('');
    try {
      const record = unwrap(await api.request(KEY, { segments: [id], signal: controller.signal }));
      if (String(idOf(record)) !== String(id)) throw new Error('Invalid request detail returned.');
      if (!controller.signal.aborted) setDetail(record);
    } catch (err) { if (!controller.signal.aborted) setDetailError(err.message); }
    finally { if (!controller.signal.aborted) setDetailLoading(false); }
  };
  const close = () => {
    if (lock.current) return;
    if (decision) { setDecision(''); setDetailError(''); return; }
    detailController.current?.abort();
    setDetail(null);
  };
  const submitDecision = async () => {
    if (lock.current || detailLoading || !canReview(detail) || !['approve', 'reject'].includes(decision)) return;
    const reason = rejectReason.trim();
    if (decision === 'reject' && (!reason || reason.length > 1500)) {
      setDetailError('Enter a valid rejection reason (1–1500 characters).'); return;
    }
    lock.current = true;
    setBusy(true);
    setDetailError('');
    const id = idOf(detail);
    const pendingToast = toast.loading(decision === 'approve' ? 'Approving request' : 'Rejecting request', 'Waiting for backend confirmation…');
    try {
      const updated = unwrap(await api.request(KEY, {
        method: 'POST', segments: [id, decision],
        body: decision === 'reject' ? { reason } : {},
      }));
      const allowed = decision === 'approve' ? ['approved', 'processing', 'completed'] : ['rejected'];
      if (String(idOf(updated)) !== String(id) || !allowed.includes(updated?.status)) throw new Error('The server did not confirm the requested decision. Refresh before retrying.');
      setDetail(old => ({ ...old, ...updated }));
      setDecision('');
      setRejectReason('');
      toast.success(decision === 'approve' ? 'Request approved' : 'Request rejected', 'Backend confirmed the decision.');
      await reload();
    } catch (err) { setDetailError(err.message); toast.error('Decision not confirmed', err.message); }
    finally { toast.dismiss(pendingToast); lock.current = false; setBusy(false); }
  };
  const filtered = rows.filter(row => {
    const text = [nameOf(row), emailOf(row), idOf(row), row.reason].join(' ').toLowerCase();
    return (status === 'all' || row.status === status || (status === 'pending' && row.status === 'pending_review')) && text.includes(search.trim().toLowerCase());
  });

  return <div className="bb-own-page bb-deletion-page">
    <AdminPageHeader title="Account Deletion Requests" eyebrow="PLATFORM / USERS" description="Review verified account deletion requests and their recorded reasons.">
      <button className="bb-admin-btn bb-admin-btn-light" type="button" onClick={reload} disabled={!configured || loading || busy}><RefreshCw size={15} /> Refresh</button>
    </AdminPageHeader>
    <div className="bb-own-grid bb-deletion-metrics">
      {[["Requests loaded", rows.length], ["Pending review", rows.filter(canReview).length], ["Approved / processing / completed", rows.filter(r => ['approved','processing','completed'].includes(r.status)).length], ["Rejected", rows.filter(r => r.status === 'rejected').length]].map(([label, count]) => <section className="bb-own-card bb-own-metric" key={label}><div className="bb-own-card-content"><small>{label}</small><strong>{loading || error ? '—' : count}</strong></div></section>)}
    </div>
    <section className="dp-panel bb-admin-panel bb-own-card"><div className="bb-own-card-content">
      <h2>Requests</h2>
      <div className="bb-own-grid">
        <label className="bb-own-field">Search<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Name, email, reason or ID" /></label>
        <label className="bb-own-field">Status<select value={status} onChange={e => setStatus(e.target.value)}>{['all','pending','pending_verification','approved','processing','completed','rejected','failed'].map(value => <option key={value} value={value}>{value.replaceAll('_',' ')}</option>)}</select></label>
      </div>
      {loading ? <p role="status">Loading requests…</p> : error ? <p className={configured ? 'bb-own-error' : 'bb-own-config'} role="status">{error} {configured && <button type="button" className="bb-admin-btn bb-admin-btn-light" onClick={reload}>Retry</button>}</p> : null}
      <div className="bb-own-table"><table><thead><tr><th>User</th><th>Reason</th><th>Requested</th><th>Status</th><th>Action</th></tr></thead><tbody>
        {filtered.map(row => <tr key={idOf(row)}><td><strong>{nameOf(row)}</strong><div>{emailOf(row)}</div></td><td className="bb-deletion-reason">{row.reason || '—'}</td><td>{displayDate(row.created_at || row.requested_at)}</td><td><AdminStatus value={row.status} /></td><td><button type="button" className="bb-admin-btn bb-admin-btn-light" disabled={idOf(row) == null || busy} onClick={() => openDetails(row)}>View details</button></td></tr>)}
      {!filtered.length && <tr><td colSpan={5} className="bb-own-empty">{loading ? 'Loading requests…' : error ? 'Request data will appear when the backend is available.' : 'No matching deletion requests.'}</td></tr>}
      </tbody></table></div>
    </div></section>
    {detail && <Modal title={decision ? (decision === 'approve' ? 'Approve deletion request?' : 'Reject deletion request?') : 'Deletion request details'} onClose={close} error={detailError} footer={<>
      <button type="button" className="bb-admin-btn bb-admin-btn-light" disabled={busy} onClick={close}>{decision ? 'Cancel' : 'Close'}</button>
      {decision ? <button type="button" className="bb-admin-btn bb-admin-btn-primary" disabled={busy} onClick={submitDecision}>{busy ? 'Saving…' : 'Confirm'}</button> : !detailLoading && !detailError && canReview(detail) && <><button type="button" className="bb-admin-btn bb-admin-btn-light" onClick={() => setDecision('reject')}>Reject</button><button type="button" className="bb-admin-btn bb-admin-btn-primary" onClick={() => setDecision('approve')}>Approve</button></>}
    </>}>
      {detailLoading ? <p role="status">Loading request details…</p> : <div className="bb-deletion-detail">
        <div className="bb-deletion-person"><RequestAvatar row={detail} /><div><strong>{nameOf(detail)}</strong><p>{emailOf(detail)}</p></div></div>
        <dl>{[['Request ID',idOf(detail)],['User ID',userOf(detail).id ?? detail.user_id],['Phone',userOf(detail).phone ?? detail.phone],['Business',detail.business_name ?? detail.workspace?.name],['Login method',userOf(detail).auth_provider ?? detail.auth_provider],['Subscription',detail.subscription?.plan_name ?? detail.plan_name],['Requested at',displayDate(detail.created_at || detail.requested_at)],['Identity verified',isVerified(detail) ? 'Yes' : 'Not confirmed'],['Status',detail.status],['Reviewed by',detail.reviewed_by?.full_name ?? detail.reviewed_by_name],['Reviewed at',displayDate(detail.reviewed_at)],['Rejection reason',detail.rejection_reason]].map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}</dl>
        <strong>User deletion reason</strong><p className="bb-deletion-reason">{detail.reason || '—'}</p>
        {decision === 'approve' && <p>Approval authorizes the backend deletion workflow. It does not establish that deletion is complete.</p>}
        {decision === 'reject' && <label className="bb-own-field">Rejection reason (required)<textarea required maxLength={1500} value={rejectReason} disabled={busy} onChange={e => setRejectReason(e.target.value)} /></label>}
      </div>}
    </Modal>}
  </div>;
}