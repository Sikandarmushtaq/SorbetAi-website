import { useState, useRef } from 'react';
import { Building2, Plus, Settings2 } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useWorkspace } from '../../../context/WorkspaceContext';
import { workspacesApi } from '../../../services/dashboard/workspaces.api';
import { useOptionalDashboardToast } from "../common/DashboardToastProvider";
import { Modal } from '../common/DashboardUI';
import './WorkspaceControls.css';

export default function WorkspaceControls() {
  const state = useWorkspace();
  const toast = useOptionalDashboardToast();
  const { user } = useAuth();
  const [mode, setMode] = useState('');
  const [name, setName] = useState('');
  const [country, setCountry] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const key = useRef('');
  if (!state) return null;
  const { directory, selected, loading, switching, switchTo, reload, notice } = state;
  const create = directory?.can_create === true;
  // Quota counts ownership only; joined workspaces are not part of it.
  const showOwnedQuota = directory?.has_primary_organization === true || directory?.owned_count > 0;
  const assigned = directory?.items?.filter(item => item.is_owner === false) || [];
  const accessibleAssigned = assigned.filter(item => item.can_access === true && item.status === 'active').length;
  const edit = selected?.status === 'active' && selected?.can_access === true && ['owner','admin'].includes(selected.role) && selected.access_manifest?.can_access === true && selected.access_manifest.permissions?.includes('workspace:update') === true;
  const open = kind => {
    setMode(kind); setError('');
    setName(kind === 'edit' ? selected.name || '' : '');
    setCountry(kind === 'edit' ? selected.country || '' : '');
    key.current = crypto.randomUUID();
  };
  const change = setter => event => {
    setter(event.target.value); key.current = crypto.randomUUID();
  };
  async function save(event) {
    event?.preventDefault();
    if (lock.current || name.trim().length < 2 || name.trim().length > 120 || (country && !/^[A-Za-z]{2}$/.test(country.trim()))) return;
    lock.current = true; setBusy(true); setError('');
    try {
      if (mode === 'create') {
        const body = { name: name.trim(), ...(country.trim() ? { country: country.trim().toUpperCase() } : {}) };
        const data = await workspacesApi.create(body, key.current);
        // The next document always reloads the authoritative list.
        if (!data?.workspace?.id) throw new Error('Workspace creation was not confirmed.');
        setMode('');
        try { await switchTo(data.workspace.id, true); }
        catch (failure) {
          toast?.warning('Workspace created; selection not saved', failure.message);
          await reload('Workspace created, but the last selection could not be saved. Select it again.');
          return;
        }
      } else {
        const body = {};
        if (name.trim() !== selected.name) body.name = name.trim();
        if (country.trim().toUpperCase() !== (selected.country || '')) {
          if (!country.trim()) throw new Error('Enter a two-letter country code.');
          body.country = country.trim().toUpperCase();
        }
        if (Object.keys(body).length) {
          await workspacesApi.update(body);
          toast?.success("Workspace updated");
        }
        setMode(''); await reload();
      }
    } catch (failure) {
      setError(failure.message || 'Operation failed.');
      toast?.error('Workspace request failed', failure.message);
      if (['WORKSPACE_LIMIT_REACHED','WORKSPACE_503_CREATE_DISABLED','WORKSPACE_403_CREATE'].includes(failure.code)) {
        setMode(''); await reload(failure.message);
      }
    } finally { lock.current = false; setBusy(false); }
  }
  return <div className="bb-workspace-controls">
    {user?.organization_name && <strong className="bb-workspace-organization">{user.organization_name}</strong>}
    <div className="bb-workspace-picker">
      <Building2 size={17} aria-hidden="true"/>
      <select aria-label="Select workspace" value={selected?.id || ''} disabled={loading || busy || switching || !directory?.items?.length}
        onChange={async event => { const id=event.target.value; if (id) { setError(''); try { await switchTo(id); } catch (failure) { setError(failure.message || 'Unable to save selected workspace.'); toast?.error('Unable to select workspace', failure.message); } } }}>
        <option value="" disabled>Select workspace</option>
        {directory?.items?.map(item => <option key={item.id} value={item.id}>{item.name}{item.status !== 'active' ? ' · ' + item.status : item.can_access !== true ? ' · Blocked' : ''}</option>)}
      </select>
    </div>
    {edit && <button className="bb-workspace-icon" type="button" disabled={switching||busy} aria-label="Edit workspace" title="Edit workspace" onClick={() => open('edit')}><Settings2 size={16}/></button>}
    {create && <button className="bb-workspace-icon" type="button" disabled={switching||busy} aria-label="Create workspace" title="Create workspace" onClick={() => open('create')}><Plus size={17}/></button>}
    {directory && showOwnedQuota && <small className="bb-workspace-quota" title="Owned workspaces">{directory.owned_count}/{directory.owned_limit} owned</small>}
    {directory && (!showOwnedQuota || assigned.length > 0) && <small className="bb-workspace-quota" title={`${accessibleAssigned} accessible of ${assigned.length} assigned workspaces`}>{assigned.length} assigned{accessibleAssigned !== assigned.length ? ` · ${accessibleAssigned} accessible` : ''}</small>}
    {!mode && notice && <span role="status" className="bb-workspace-error">{notice}</span>}
    {!mode && error && <span role="alert" className="bb-workspace-error">{error}</span>}
    {mode && <Modal title={mode === 'create' ? 'Create workspace' : 'Edit workspace'} description={mode === 'create' ? 'Your new workspace starts with separate data and channels.' : 'Update this workspace only.'}
      error={error} onClose={() => { if (!busy) setMode(''); }}
      footer={<><button className="dp-secondary-button" disabled={busy} onClick={() => setMode('')}>Cancel</button><button className="dp-primary-button" disabled={busy || name.trim().length < 2 || name.trim().length > 120 || Boolean(country && !/^[A-Za-z]{2}$/.test(country.trim()))} onClick={save}>{busy ? 'Saving…' : mode === 'create' ? 'Create workspace' : 'Save changes'}</button></>}>
      <form className="bb-workspace-form" onSubmit={save}>
        <label>Workspace name<input required minLength={2} maxLength={120} disabled={busy} value={name} onChange={change(setName)}/></label>
        <label>Country code<input maxLength={2} disabled={busy} placeholder="US" value={country} onChange={change(setCountry)}/></label>
      </form>
    </Modal>}
  </div>;
}