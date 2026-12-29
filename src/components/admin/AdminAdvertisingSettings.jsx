import { useState, useRef } from 'react';
import { adminWorkspacesApi } from '../../services/admin/adminWorkspaces.api';
import { formatDate } from './AdminUI';

export default function AdminAdvertisingSettings({ workspaceId, value, onReload, disabled = false }) {
  const [enabled, setEnabled] = useState(value.enabled === true);
  const [limit, setLimit] = useState(String(value.accounts_max ?? ''));
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const valid = /^\d+$/.test(limit) && Number(limit) <= 50 && reason.trim().length >= 1 && reason.trim().length <= 200 && typeof value.revision === 'string';
  async function save(e) {
    e.preventDefault();
    if (!valid || lock.current) return;
    if (!window.confirm('Save this workspace advertising access and account limit? Existing connections and Meta ads are not removed.')) return;
    lock.current = true; setBusy(true); setError('');
    try { await adminWorkspacesApi.advertising(workspaceId, { enabled, accounts_max: Number(limit), reason: reason.trim(), expected_revision: value.revision }); await onReload(); }
    catch (e) {
      if (e.code === 'WORKSPACE_VERSION_CONFLICT') { window.alert('Advertising settings changed. Review the latest values before saving.'); await onReload(); }
      else setError(e.message);
    } finally { lock.current = false; setBusy(false); }
  }
  return <section className="bb-ws-admin-detail"><h3>Ad Manager</h3>
    <p>Server: {value.available_on_server ? 'Available' : 'Off'} · Onboarding: {value.onboarding_available_on_server ? 'Available' : 'Off'}</p>
    <p>Connected accounts: {value.accounts_connected ?? '—'}</p>
    <p>Manage, insights and AI are not released.</p>
    {error && <p role="alert">{error}</p>}
    <form onSubmit={save}>
      <label><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} disabled={busy || disabled}/> Enable Ad Manager</label>
      <label>Account limit<input type="number" min="0" max="50" step="1" value={limit} onChange={e => setLimit(e.target.value)} disabled={busy || disabled}/></label>
      <label>Reason<textarea value={reason} maxLength={200} onChange={e => setReason(e.target.value)} disabled={busy || disabled}/></label>
      <button type="submit" className="bb-admin-btn bb-admin-btn-light" disabled={busy || disabled || !valid}>Save advertising settings</button>
    </form>
    <h4>Advertising history</h4>
    {(value.history || []).map((row,i) => <article key={i} className="bb-ws-history"><strong>{row.key}: {String(row.previous)} → {String(row.value)}</strong><p>{row.reason}</p><small>{row.actor_name || row.actor_type} · {formatDate(row.created_at)}</small></article>)}
  </section>;
}
