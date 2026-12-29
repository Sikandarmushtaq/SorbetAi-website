import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Megaphone, ShieldCheck, History, ArrowRight } from 'lucide-react';
import { Modal } from '../dashboard/common/DashboardUI';
import { adminWorkspacesApi } from '../../services/admin/adminWorkspaces.api';
import { formatDate, valueOrDash } from './AdminUI';
import { useAdminToast } from './AdminToastProvider';
import AdminAdvertisingSettings from './AdminAdvertisingSettings';
import './AdminWorkspaceManager.css';

const unwrap = data => data?.workspace ? {
  ...data.workspace,
  owner: data.owner ?? data.workspace.owner,
  member_count: data.member_count ?? data.workspace.member_count,
  history: data.history ?? data.workspace.history,
} : data;
const ownerLabel = v => typeof v === 'string' ? v : v?.full_name || v?.name || v?.email || v?.id || '—';
const statusText = { active: 'Active', inactive: 'Inactive', suspended: 'Suspended' };
const WorkspaceStatus = ({value}) => <span className={"bb-wm-badge "+(value==="active"?"is-on":value==="suspended"?"is-danger":"is-off")}>{statusText[value] || "Not reported"}</span>;
const statusNote = {
  active: 'Restore normal workspace access, subject to existing permissions and feature settings.',
  inactive: 'Block normal workspace access. The owner can still sign in and use other workspaces.',
  suspended: 'Suspend this workspace. The owner and other workspaces are not affected.',
};

export default function AdminWorkspaceManager({ workspaceId, onClose, onChanged }) {
  const toast = useAdminToast();
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('access');
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('');
  const [campaignReason, setCampaignReason] = useState('');
  const [review, setReview] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  const load = useCallback(async signal => {
    setLoading(true); setError('');
    try {
      const record = unwrap(await adminWorkspacesApi.get(workspaceId, signal));
      if (signal?.aborted || !mounted.current) return;
      if (record?.id !== workspaceId || !Number.isInteger(record.status_version)) throw new Error('Invalid workspace details or status version.');
      setDetail(record); setTarget(record.status); setReason(''); setCampaignReason(''); setReview('');
    } catch (e) {
      if (!signal?.aborted && mounted.current) {
        setDetail(null); setError(e.message); toast.error('Unable to load workspace', e.message);
      }
    } finally {
      if (!signal?.aborted && mounted.current) setLoading(false);
    }
  }, [workspaceId, toast]);
  useEffect(() => {
    mounted.current = true;
    const c = new AbortController();
    load(c.signal);
    return () => { mounted.current = false; c.abort(); };
  }, [load]);
  // Separate mutation confirmation from reload. A successful write is not a
  // failed write if the subsequent GET cannot load the new record.
  async function run(action, title) {
    if (lock.current || loading || !detail) return false;
    lock.current = true; setBusy(true); setError('');
    try {
      await toast.track(action, { loading: 'Saving workspace changes…', success: title, error: 'Workspace update failed' });
      await load();
      onChanged?.();
      return true;
    } catch (e) {
      if (e.code === 'WORKSPACE_VERSION_CONFLICT') {
        await load();
        setError('Settings changed elsewhere. Review the latest values before saving again.');
      } else setError(e.message);
      return false;
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  const close = () => { if (!lock.current) onClose(); };
  const statusValid = detail && target !== detail.status && statusText[target] && reason.trim() && reason.trim().length <= 500;
  const campaignValid = campaignReason.trim() && campaignReason.trim().length <= 500;
  const switchTab = key => { setTab(key); setReview(''); setError(''); };
  return <Modal className="bb-admin-workspace-modal" title="Manage workspace" description={detail ? 'Manage access and features for '+detail.name+'.' : 'Workspace settings and access controls.'} onClose={close} error={error}
    footer={<><button className="dp-secondary-button" disabled={busy || loading} onClick={() => load()}>Refresh</button><button className="dp-secondary-button" disabled={busy} onClick={close}>Close</button></>}>
    {!detail ? <p role="status">{loading ? 'Loading workspace details…' : 'Workspace details unavailable. Refresh to try again.'}</p> : <div className="bb-wm">
      <div className="bb-wm-summary"><span className="bb-wm-icon"><Building2 size={23}/></span><div className="bb-wm-identity"><strong>{detail.name}</strong><small>Owner: {ownerLabel(detail.owner)} · Members: {valueOrDash(detail.member_count)}</small><small className="bb-ws-id">ID: {detail.id}</small></div><WorkspaceStatus value={detail.status}/></div>
      <nav className="bb-wm-nav" aria-label="Workspace settings">
        <button type="button" aria-pressed={tab==='access'} disabled={busy || loading} onClick={()=>switchTab('access')}><ShieldCheck size={17}/> Access & campaigns</button>
        {detail.advertising && <button type="button" aria-pressed={tab==='ads'} disabled={busy || loading} onClick={()=>switchTab('ads')}><Megaphone size={17}/> Ad Manager</button>}
        <button type="button" aria-pressed={tab==='history'} disabled={busy || loading} onClick={()=>switchTab('history')}><History size={17}/> Status history</button>
      </nav>
      {tab==='access' && <>
        <section className="bb-wm-card"><div className="bb-wm-card-head"><div><h3>Workspace access</h3><p>Change only this workspace's lifecycle status.</p></div><WorkspaceStatus value={detail.status}/></div>
          <div className="bb-wm-form"><label>New status<select value={target} disabled={busy || loading || review==='status'} onChange={e=>{setTarget(e.target.value);setReview('');}}>{Object.entries(statusText).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
          <label>Reason <span className="bb-wm-required">Required</span><textarea rows={2} maxLength={500} value={reason} disabled={busy || loading || review==='status'} onChange={e=>setReason(e.target.value)} placeholder="Explain why access is changing."/></label></div>
          {target!==detail.status && <p className="bb-wm-note">{statusNote[target]}</p>}
          {review==='status' ? <div className="bb-wm-review"><strong>Confirm: {statusText[detail.status]} → {statusText[target]}</strong><p>{reason}</p><div className="bb-wm-actions"><button type="button" className="bb-wm-secondary" disabled={busy} onClick={()=>setReview('')}>Back</button><button type="button" className="bb-wm-primary" disabled={!statusValid || busy || loading} onClick={()=>run(()=>adminWorkspacesApi.status(detail.id,{status:target,reason:reason.trim(),expected_status_version:detail.status_version}),'Workspace status updated')}>{busy?'Saving…':'Confirm status change'}</button></div></div> : <div className="bb-wm-actions"><button type="button" className="bb-wm-primary" disabled={!statusValid || busy || loading} onClick={()=>setReview('status')}>Review status change <ArrowRight size={15}/></button></div>}
        </section>
        {typeof detail.campaigns_enabled === 'boolean' && <section className="bb-wm-card"><div className="bb-wm-card-head"><div><h3>Campaign access</h3><p>Controls WhatsApp templates, contacts and campaigns for this workspace.</p></div><span className={'bb-wm-badge '+(detail.campaigns_enabled?'is-on':'is-off')}>{detail.campaigns_enabled?'Enabled':'Disabled'}</span></div>
          <label>Reason <span className="bb-wm-required">Required</span><textarea rows={2} maxLength={500} value={campaignReason} onChange={e=>{setCampaignReason(e.target.value);setReview('');}} disabled={busy||loading||review==='campaign'} placeholder="Explain why campaign access is changing."/></label>
          {review==='campaign' ? <div className="bb-wm-review"><strong>{detail.campaigns_enabled?'Disable':'Enable'} campaigns?</strong><p>{campaignReason}</p><div className="bb-wm-actions"><button className="bb-wm-secondary" disabled={busy} onClick={()=>setReview('')}>Back</button><button className="bb-wm-primary" disabled={busy||loading||!campaignValid} onClick={()=>run(()=>adminWorkspacesApi.campaignsFeature(detail.id,{enabled:!detail.campaigns_enabled,reason:campaignReason.trim()}),'Campaign access updated')}>{busy?'Saving…':'Confirm campaign change'}</button></div></div>:<div className="bb-wm-actions"><button className="bb-wm-primary" disabled={!campaignValid||busy||loading} onClick={()=>setReview('campaign')}>{detail.campaigns_enabled?'Disable':'Enable'} campaigns</button></div>}
        </section>}
        <Link className="bb-wm-link" to={'/admin/businesses/'+encodeURIComponent(detail.id)}>View business details <ArrowRight size={15}/></Link>
      </>}
      {tab==='ads' && detail.advertising && <AdminAdvertisingSettings key={detail.advertising.revision} value={detail.advertising} disabled={busy||loading}
        onSave={body=>run(()=>adminWorkspacesApi.advertising(detail.id,body),'Advertising settings saved')}/>}
      {tab==='history' && <section className="bb-wm-card"><h3>Status history</h3>{Array.isArray(detail.history)&&detail.history.length?detail.history.map((entry,i)=><article className="bb-wm-history" key={entry.id||i}><strong>{entry.from_status||entry.old_status||'—'} → {entry.to_status||entry.new_status||entry.status||'—'}</strong><p>{entry.reason||'—'}</p><small>{formatDate(entry.created_at||entry.changed_at)}</small></article>):<p className="bb-wm-empty">No status changes recorded.</p>}</section>}
    </div>}
  </Modal>;
}
