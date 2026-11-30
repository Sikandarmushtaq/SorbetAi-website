import { useEffect, useRef, useState } from 'react';
import { AdminPageHeader } from '../../components/admin/AdminUI';
import { useAdminToast } from '../../components/admin/AdminToastProvider';
import { Modal } from '../../components/dashboard/common/DashboardUI';
import { Attachments, ReplyComposer, Filter, Pager, ErrorBox, FieldErrors, useModuleList, useModuleDetail, useDebounce, recordId, dateLabel, label, TYPES, MODERATION, IMPLEMENTATION, STATUSES, CATEGORIES, PRIORITIES, PAGE_SIZE } from '../../components/shared/SupportSuggestionUI';
import './AdminBusinessPages.css';
import './AdminSupportSuggestionModule.css';

const SUGGESTION_METRICS = ['total', 'pending', 'approved', 'rejected', 'hidden', 'total_votes'];
const TICKET_METRICS = ['total', 'open', 'in_progress', 'resolved', 'closed', 'urgent'];
function useSummary(api, revision) {
  const [state, setState] = useState({ data: null, error: '' });
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setState({ data: null, error: '' });
    api.request({ action: 'summary', signal: controller.signal }).then(data => {
      if (active) setState({ data: data?.summary ?? data, error: '' });
    }).catch(err => { if (active) setState({ data: null, error: err.message }); });
    return () => { active = false; controller.abort(); };
  }, [api, revision]);
  return state;
}
function Submitter({ detail }) {
  const user = detail.user ?? detail.submitter ?? detail.created_by_user ?? {};
  const workspace = detail.workspace;
  const name = user.full_name || [user.first_name, user.last_name].filter(Boolean).join(' ') || user.name;
  const plan = detail.subscription;
  return <section className="bss-admin-person"><h3>Submitted by</h3><p>{name || '—'}</p><p>{user.email || '—'}</p>{user.phone && <p>{user.phone}</p>}<p>Business: {detail.workspace_name || workspace?.name || '—'}</p>{plan && <p>Subscription: {typeof plan === 'string' ? plan : plan.plan_name || plan.plan?.name || plan.status || '—'}</p>}</section>;
}
function TicketThread({ detail, api, id, notify }) {
  const replies = Array.isArray(detail.replies) ? detail.replies : Array.isArray(detail.messages) ? detail.messages : [];
  return <div className="bss-thread"><article><strong>Original request</strong><small>{dateLabel(detail.created_at)}</small><p>{detail.message ?? detail.description ?? '—'}</p><Attachments api={api} ticketId={id} attachments={detail.attachments} notify={notify}/></article>{replies.map((reply,i) => <article key={reply.id ?? i}><strong>{reply.author_name || reply.author?.full_name || (typeof reply.author === 'string' ? reply.author : null) || (['admin','superadmin'].includes(reply.author_type ?? reply.sender_type) ? 'Bellbee Support' : 'Business user')}</strong><small>{dateLabel(reply.created_at)}</small><p>{reply.message ?? reply.body ?? ''}</p><Attachments api={api} ticketId={id} attachments={reply.attachments} notify={notify}/></article>)}</div>;
}
function DetailEditor({ detail, api, id, isSuggestion, notify, refresh, onClose }) {
  const [form, setForm] = useState(() => isSuggestion ? { moderation_status: detail.moderation_status ?? '', implementation_status: detail.implementation_status ?? '', admin_response: detail.admin_response ?? '', rejection_reason: detail.rejection_reason ?? '' } : { status: detail.status ?? '', priority: detail.priority ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const lock = useRef(false);
  const set = (k,v) => { setForm(old => ({ ...old, [k]: v })); setError(null); };
  const changed = Object.keys(form).filter(k => form[k] !== (detail[k] ?? ''));
  async function save() {
    if (lock.current || !changed.length) return;
    if (isSuggestion && form.moderation_status === 'rejected' && !form.rejection_reason.trim()) { setError({ message: 'A rejection reason is required.', errors: [{field:'rejection_reason',message:'A rejection reason is required.'}] }); return; }
    if (!confirm && ((isSuggestion && changed.includes('moderation_status') && ['rejected','hidden'].includes(form.moderation_status)) || (!isSuggestion && changed.includes('status') && form.status === 'closed'))) { setConfirm(true); return; }
    lock.current = true; setBusy(true); setError(null);
    const body = Object.fromEntries(changed.map(k => [k, typeof form[k] === 'string' ? form[k].trim() : form[k]]));
    if (isSuggestion && form.moderation_status === 'rejected') body.rejection_reason = form.rejection_reason.trim();
    try { await api.request({method:'PATCH',id,body}); notify(isSuggestion ? 'Suggestion updated.' : 'Ticket updated.', 'success'); setConfirm(false); refresh(); }
    catch (err) { setError(err); notify(err.message,'error'); setConfirm(false); }
    finally { lock.current = false; setBusy(false); }
  }
  return <Modal title={detail.title || detail.subject || 'Details'} description={String(detail.reference || detail.ticket_number || id)} onClose={() => {if (!busy) onClose();}} footer={<><button type="button" className="bb-admin-btn bb-admin-btn-light" disabled={busy} onClick={() => confirm ? setConfirm(false) : onClose()}>{confirm ? 'Cancel' : 'Close'}</button><button type="button" className="bb-admin-btn bb-admin-btn-primary" disabled={busy || !changed.length} onClick={save}>{busy ? 'Saving…' : confirm ? 'Confirm' : 'Save changes'}</button></>}>
    <div className="bss-admin-detail"><Submitter detail={detail}/><p className="bss-muted">Created: {dateLabel(detail.created_at)}</p>
    {isSuggestion ? <><p>Type: {label(detail.type)}</p><p>Votes: {detail.vote_count ?? detail.votes_count ?? detail.total_votes ?? '—'}</p><p className="bss-message">{detail.description}</p></> : <p>Category: {label(detail.category)}</p>}
    <fieldset disabled={busy || confirm} className="bss-admin-fields"><legend>Manage {isSuggestion ? 'suggestion' : 'ticket'}</legend>{isSuggestion ? <><Filter title="Moderation status" options={MODERATION} all={false} value={form.moderation_status} onChange={v=>set('moderation_status',v)}/><FieldErrors error={error} field="moderation_status"/><Filter title="Implementation status" options={IMPLEMENTATION} all={false} value={form.implementation_status} onChange={v=>set('implementation_status',v)}/><FieldErrors error={error} field="implementation_status"/><label>Admin response<textarea value={form.admin_response} onChange={e=>set('admin_response',e.target.value)} rows={3}/></label><FieldErrors error={error} field="admin_response"/>{form.moderation_status === 'rejected' && <><label>Rejection reason (required)<textarea value={form.rejection_reason} required onChange={e=>set('rejection_reason',e.target.value)} rows={3}/></label><FieldErrors error={error} field="rejection_reason"/></>}</> : <><Filter title="Status" options={STATUSES} all={false} value={form.status} onChange={v=>set('status',v)}/><FieldErrors error={error} field="status"/><Filter title="Priority" options={PRIORITIES} all={false} value={form.priority} onChange={v=>set('priority',v)}/><FieldErrors error={error} field="priority"/></>}</fieldset>
    <FieldErrors error={error}/>{confirm && <p className="bss-error" role="alert">Confirm this status change? Choose Cancel to return without saving.</p>}
    {!isSuggestion && <><h3>Conversation</h3><TicketThread detail={detail} api={api} id={id} notify={notify}/>{!busy && !confirm && <ReplyComposer api={api} ticketId={id} status={detail.status} notify={notify} refresh={refresh}/>}</>}
    </div>
  </Modal>;
}
export default function AdminSupportSuggestionModule({ api, kind }) {
  const isSuggestion = kind === 'suggestions'; const toast = useAdminToast();
  const notify = (message, type = 'info') => { (toast[type] || toast.info)(message); };
  const [search,setSearch]=useState(''); const [status,setStatus]=useState(''); const [type,setType]=useState(''); const [other,setOther]=useState(''); const [sort,setSort]=useState('newest');
  const [page,setPage]=useState(1); const [revision,setRevision]=useState(0); const [id,setId]=useState(null); const [detailRevision,setDetailRevision]=useState(0);
  const debounced=useDebounce(search);
  const query = isSuggestion ? { search:debounced, moderation_status:status, type, implementation_status:other, sort, page, page_size:PAGE_SIZE } : { search:debounced, status, category:type, priority:other, page, page_size:PAGE_SIZE };
  const {rows,total,loading,error}=useModuleList(api,kind,query,revision);
  const summary=useSummary(api,revision);
  const detail=useModuleDetail(api,isSuggestion?'suggestion':'ticket',id,detailRevision);
  const refreshList=()=>setRevision(v=>v+1);
  const refresh=()=>{refreshList();setDetailRevision(v=>v+1);};
  const change=setter=>v=>{setter(v);setPage(1);};
  const close=()=>setId(null);
  return <main className="bb-own-page bss-admin-page"><AdminPageHeader title={isSuggestion?'Suggestion Box':'Support Tickets'} description={isSuggestion?'Review business feedback and manage feature suggestions.':'Review and resolve business support requests.'}><button type="button" className="bb-admin-btn bb-admin-btn-light" onClick={refreshList} disabled={loading}>Refresh</button></AdminPageHeader>
    <div className="bb-own-grid bss-admin-metrics">{(isSuggestion?SUGGESTION_METRICS:TICKET_METRICS).map(k=><section key={k} className="bb-own-card bb-own-metric"><div className="bb-own-card-content"><small>{label(k)}</small><strong>{summary.data?.[k] ?? summary.data?.counts?.[k] ?? '—'}</strong></div></section>)}</div><ErrorBox error={summary.error} retry={refreshList}/>
    <section className="dp-panel bb-admin-panel bb-own-card"><div className="bb-own-card-content"><div className="bss-filters"><input aria-label="Search" placeholder={isSuggestion?'Search suggestions…':'Search tickets…'} value={search} onChange={e=>change(setSearch)(e.target.value)}/><Filter title={isSuggestion?'Type':'Category'} options={isSuggestion?TYPES:CATEGORIES} value={type} onChange={change(setType)}/><Filter title={isSuggestion?'Moderation':'Status'} options={isSuggestion?MODERATION:STATUSES} value={status} onChange={change(setStatus)}/><Filter title={isSuggestion?'Implementation':'Priority'} options={isSuggestion?IMPLEMENTATION:PRIORITIES} value={other} onChange={change(setOther)}/>{isSuggestion && <Filter title="Sort" options={['newest','most_voted']} all={false} value={sort} onChange={change(setSort)}/>}</div>
    <ErrorBox error={error} retry={refreshList}/><div className="bb-own-table"><table><thead><tr><th>{isSuggestion?'Suggestion':'Ticket'}</th><th>Business</th><th>{isSuggestion?'Votes':'Priority'}</th><th>Status</th><th>Created</th><th>Action</th></tr></thead><tbody>{rows.map((r,i)=><tr key={recordId(r)??i}><td><strong>{r.title||r.subject||'—'}</strong><div>{label(r.type||r.category)}</div></td><td>{r.workspace_name||r.workspace?.name||r.business_name||'—'}</td><td>{isSuggestion?r.vote_count??r.votes_count??r.total_votes??'—':label(r.priority)}</td><td><span className="bss-status">{label(isSuggestion?r.moderation_status:r.status)}</span>{isSuggestion && <span className="bss-status">{label(r.implementation_status)}</span>}</td><td>{dateLabel(r.created_at)}</td><td><button type="button" className="bb-admin-btn bb-admin-btn-light" disabled={!recordId(r)} onClick={()=>setId(String(recordId(r)))}>View details</button></td></tr>)}{!rows.length && <tr><td colSpan={6}>{loading?'Loading…':error?'Unable to load records.':'No matching records.'}</td></tr>}</tbody></table></div><Pager page={page} setPage={setPage} total={total} count={rows.length} disabled={loading||Boolean(error)}/></div></section>
    {id && (detail.loading || detail.error || !detail.detail ? <Modal title="Details" onClose={close}><ErrorBox error={detail.error} retry={()=>setDetailRevision(v=>v+1)}/>{detail.loading && <p role="status">Loading details…</p>}</Modal> : <DetailEditor key={`${id}-${detailRevision}`} detail={detail.detail} api={api} id={id} isSuggestion={isSuggestion} notify={notify} refresh={refresh} onClose={close}/>)}
  </main>;
}