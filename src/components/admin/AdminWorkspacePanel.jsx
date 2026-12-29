import AdminWorkspaceManager from './AdminWorkspaceManager';
import { useEffect, useState } from 'react';
import { adminWorkspacesApi } from '../../services/admin/adminWorkspaces.api';
import { AdminStatus, valueOrDash } from './AdminUI';
import { useAdminToast } from './AdminToastProvider';
import './AdminWorkspacePanel.css';

export default function AdminWorkspacePanel({ userId }) {
  const toast = useAdminToast();
  const [directory, setDirectory] = useState(null);
  const [revision, refresh] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    adminWorkspacesApi.listForUser(userId, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(data?.items) || !Array.isArray(data?.memberships)) throw new Error('Invalid workspace list.');
      setDirectory(data);
    }).catch(failure => { if (!controller.signal.aborted) { setError(failure.message); setDirectory(null); toast.error("Unable to load workspaces", failure.message); }})
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [userId, revision, toast]);
  function table(rows, owned) {
    if (!rows?.length) return <p className="bb-admin-soft-empty">No {owned ? 'owned workspaces' : 'other memberships'}.</p>;
    return <div className="bb-admin-table-wrap"><table className="bb-admin-table"><thead><tr><th>Workspace</th><th>Role</th><th>Status</th><th>Plan</th><th>Action</th></tr></thead><tbody>
      {rows.map(row => { const workspace = row.workspace || row; const id = workspace.id || row.workspace_id; return <tr key={id}>
        <td><strong>{workspace.name || 'Workspace'}</strong><small className="bb-ws-id">{id}</small></td><td>{owned ? 'owner' : valueOrDash(row.role)}</td><td><AdminStatus value={workspace.status}/></td><td>{valueOrDash(typeof workspace.plan === 'string' ? workspace.plan : workspace.plan?.name)}</td>
        <td><button className="bb-wm-primary" disabled={!id} onClick={() => setSelected(id)}>Manage workspace</button></td>
      </tr>; })}
    </tbody></table></div>;
  }
  return <section className="dp-panel bb-admin-panel bb-admin-workspaces">
    <div className="bb-admin-panel-heading"><div><h2>Workspaces</h2><p className="bb-admin-muted">Manage workspace status independently of the user account.</p></div><button className="bb-admin-btn bb-admin-btn-light" disabled={loading} onClick={() => refresh(n => n + 1)}>Refresh</button></div>
    {error && <p role="alert" className="bb-ws-error">{error}</p>}
    {loading ? <p role="status">Loading workspaces…</p> : directory && <>
      <h3>Owned workspaces ({directory.owned_count ?? '—'}/{directory.owned_limit ?? '—'})</h3>{table(directory.items, true)}
      <h3>Other workspace memberships</h3>{table(directory.memberships, false)}
    </>}
    {selected && <AdminWorkspaceManager key={selected} workspaceId={selected} onClose={() => setSelected('')} onChanged={() => refresh(n => n + 1)} />}
  </section>;
}