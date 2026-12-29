import AdminAdvertisingSettings from './AdminAdvertisingSettings';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminWorkspacesApi } from '../../services/admin/adminWorkspaces.api';
import { AdminStatus, formatDate, valueOrDash } from './AdminUI';
import { Modal } from '../dashboard/common/DashboardUI';
import './AdminWorkspacePanel.css';

const unwrap = data => data?.workspace ? { ...data.workspace, owner: data.owner ?? data.workspace.owner, member_count: data.member_count ?? data.workspace.member_count, history: data.history ?? data.workspace.history } : data;
const ownerLabel = value => typeof value === 'string' ? value : value?.full_name || value?.name || value?.email || value?.id || '—';
export default function AdminWorkspacePanel({ userId }) {
  const [directory, setDirectory] = useState(null);
  const [revision, refresh] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState('');
  const [detail, setDetail] = useState(null);
  const [detailError, setDetailError] = useState('');
  const [conflictNotice, setConflictNotice] = useState('');
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    adminWorkspacesApi.listForUser(userId, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(data?.items) || !Array.isArray(data?.memberships)) throw new Error('Invalid workspace list.');
      setDirectory(data);
    }).catch(failure => { if (!controller.signal.aborted) { setError(failure.message); setDirectory(null); }})
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [userId, revision]);
  useEffect(() => {
    if (!selected) { setDetail(null); return; }
    const controller = new AbortController();
    setDetail(null); setDetailError(''); setConfirm(false); setReason(''); setTarget('');
    adminWorkspacesApi.get(selected, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      const record = unwrap(data);
      if (record?.id !== selected || !Number.isInteger(record.status_version)) throw new Error('Invalid workspace detail or status version.');
      setDetail(record); setTarget(record.status);
    }).catch(failure => { if (!controller.signal.aborted) setDetailError(failure.message); });
    return () => controller.abort();
  }, [selected, revision]);
  async function save() {
    if (lock.current || !detail || !confirm || !reason.trim() || reason.length > 500 || target === detail.status) return;
    lock.current = true; setBusy(true); setDetailError('');
    try {
      await adminWorkspacesApi.status(detail.id, { status: target, reason: reason.trim(), expected_status_version: detail.status_version });
      setConfirm(false); setConflictNotice(''); refresh(n => n + 1);
    } catch (failure) {
      if (failure.code === 'WORKSPACE_VERSION_CONFLICT') {
        setConfirm(false); refresh(n => n + 1);
        setConflictNotice('Workspace status changed. Review the fresh status and confirm again.');
      } else setDetailError(failure.message);
    } finally { lock.current = false; setBusy(false); }
  }
  function table(rows, owned) {
    if (!rows?.length) return <p className="bb-admin-soft-empty">No {owned ? 'owned workspaces' : 'other memberships'}.</p>;
    return <div className="bb-admin-table-wrap"><table className="bb-admin-table"><thead><tr><th>Workspace</th><th>Role</th><th>Status</th><th>Plan</th><th>Action</th></tr></thead><tbody>
      {rows.map(row => { const workspace = row.workspace || row; const id = workspace.id || row.workspace_id; return <tr key={id}>
        <td><strong>{workspace.name || 'Workspace'}</strong><small className="bb-ws-id">{id}</small></td><td>{owned ? 'owner' : valueOrDash(row.role)}</td><td><AdminStatus value={workspace.status}/></td><td>{valueOrDash(typeof workspace.plan === 'string' ? workspace.plan : workspace.plan?.name)}</td>
        <td><button className="bb-admin-btn bb-admin-btn-light" disabled={!id || busy} onClick={() => { setConflictNotice(''); setSelected(id); }}>Manage</button></td>
      </tr>; })}
    </tbody></table></div>;
  }
  return <section className="dp-panel bb-admin-panel bb-admin-workspaces">
    <div className="bb-admin-panel-heading"><div><h2>Workspaces</h2><p className="bb-admin-muted">Manage workspace status independently of the user account.</p></div><button className="bb-admin-btn bb-admin-btn-light" disabled={loading || busy} onClick={() => refresh(n => n + 1)}>Refresh</button></div>
    {error && <p role="alert" className="bb-ws-error">{error}</p>}
    {loading ? <p role="status">Loading workspaces…</p> : directory && <>
      <h3>Owned workspaces ({directory.owned_count ?? '—'}/{directory.owned_limit ?? '—'})</h3>{table(directory.items, true)}
      <h3>Other workspace memberships</h3>{table(directory.memberships, false)}
    </>}
    {selected && <Modal title={confirm ? 'Confirm workspace status change' : 'Workspace details'} description={confirm ? 'Only this workspace will be affected. The owner’s login and other workspaces are unchanged.' : undefined}
      onClose={() => { if (!busy) { setSelected(''); setConfirm(false); } }} error={detailError}
      footer={<><button className="dp-secondary-button" disabled={busy} onClick={() => confirm ? setConfirm(false) : setSelected('')}>{confirm ? 'Back' : 'Close'}</button>
      {detail && <button className="dp-primary-button" disabled={busy || target === detail.status || !reason.trim() || reason.length > 500 || !['active','inactive','suspended'].includes(target)} onClick={() => confirm ? save() : setConfirm(true)}>{busy ? 'Saving…' : confirm ? 'Confirm status change' : 'Review status change'}</button>}</>}>
      {!detail && !detailError && <p role="status">Loading workspace…</p>}
      {conflictNotice && <p role="alert" className="bb-ws-error">{conflictNotice}</p>}
      {detail && <div className="bb-ws-admin-detail">
        <strong>{detail.name}</strong><small className="bb-ws-id">ID: {detail.id}</small>
        <p>Owner: {ownerLabel(detail.owner)}</p><p>Members: {valueOrDash(detail.member_count)}</p><p>Current status: <AdminStatus value={detail.status}/></p>
        {typeof detail.campaigns_enabled === 'boolean' && <div className="cr-row"><span>Campaigns: {detail.campaigns_enabled ? 'Enabled' : 'Disabled'}</span><button className="bb-admin-btn bb-admin-btn-light" disabled={busy || confirm} onClick={async () => { const reason = window.prompt('Reason for changing this workspace campaign feature'); if (!reason?.trim() || reason.length > 500 || lock.current) return; lock.current=true;setBusy(true);try { await adminWorkspacesApi.campaignsFeature(detail.id,{enabled:!detail.campaigns_enabled,reason:reason.trim()});refresh(n=>n+1); }catch(e){setDetailError(e.message);}finally{lock.current=false;setBusy(false);} }}>{detail.campaigns_enabled?'Disable campaigns':'Enable campaigns'}</button></div>}
        {!confirm && detail.advertising && <AdminAdvertisingSettings key={detail.advertising.revision} workspaceId={detail.id} value={detail.advertising} disabled={busy} onReload={() => refresh(n=>n+1)} />}
        <label>New status<select value={target} onChange={event => setTarget(event.target.value)} disabled={busy || confirm}><option value="active">Active</option><option value="inactive">Inactive</option><option value="suspended">Suspended</option></select></label>
        <label>Reason<textarea maxLength={500} rows={3} required value={reason} onChange={event => setReason(event.target.value)} disabled={busy || confirm}/></label><small>{reason.length}/500</small>
        {!confirm && <><Link className="bb-admin-deep-link" to={'/admin/businesses/' + encodeURIComponent(detail.id)}>View business details</Link>
        <h3>Status history</h3>{Array.isArray(detail.history) && detail.history.length ? detail.history.map((entry, i) => <article className="bb-ws-history" key={entry.id || i}><strong>{entry.from_status || entry.old_status || '—'} → {entry.to_status || entry.new_status || entry.status || '—'}</strong><p>{entry.reason || '—'}</p><small>{formatDate(entry.created_at || entry.changed_at)}</small></article>) : <p>No status history returned.</p>}</>}
      </div>}
    </Modal>}
  </section>;
}