import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth, WorkspaceAuthScope } from './AuthContext';
import { workspacesApi } from '../services/dashboard/workspaces.api';
import { activateWorkspace, updateWorkspacePermissions, resetWorkspace, stopWorkspace, isWorkspaceId } from '../services/workspaceScope';
import WorkspaceControls from '../components/dashboard/layout/WorkspaceControls';

const WorkspaceContext = createContext(null);
export const useWorkspace = () => useContext(WorkspaceContext);
const blocked = item => item?.status !== 'active' || item?.can_access !== true;
function defaultWorkspace(items) {
  return items.find(row => row.is_default === true) || (items.length === 1 ? items[0] : null);
}
function validDirectory(data) {
  if (!Array.isArray(data?.items) || !data.items.every(item => isWorkspaceId(item.id) && ['active','inactive','suspended'].includes(item.status) && typeof item.can_access === 'boolean' && (item.is_default === undefined || typeof item.is_default === 'boolean') && ['owner','admin','agent','viewer','support_agent'].includes(item.role)) ||
    data.items.filter(item => item.is_default === true).length > 1 || !Number.isInteger(data.owned_count) || !Number.isInteger(data.owned_limit) ||
    !Number.isInteger(data.remaining_owned_slots) || typeof data.can_create !== 'boolean') throw new Error('Invalid workspace directory response.');
  return data;
}
export function WorkspaceGate({ children }) {
  const { user } = useAuth();
  return <WorkspaceSession key={user?.id}>{children}</WorkspaceSession>;
}
function WorkspaceSession({ children }) {
  const { signOut } = useAuth();
  const [directory, setDirectory] = useState(null);
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [switching, setSwitching] = useState(false);
  const switchLock = useRef(false);
  const switchRequest = useRef(null);
  const generation = useRef(0);
  const read = useRef(null);
  const reload = useCallback(async (message = '') => {
    setNotice(typeof message === 'string' ? message : '');
    const version = ++generation.current;
    read.current?.abort();
    const abort = new AbortController(); read.current = abort;
    const valid = () => version === generation.current && !abort.signal.aborted;
    resetWorkspace(); setLoading(true); setDetail(null); setError('');
    try {
      const data = validDirectory(await workspacesApi.list(abort.signal));
      if (!valid()) return;
      setDirectory(data);
      const item = defaultWorkspace(data.items);
      setSelected(item);
      // A disabled member or non-active workspace must never bootstrap scoped APIs.
      if (!item || blocked(item)) return;
      activateWorkspace(item.id);
      const response = await workspacesApi.current(abort.signal);
      if (!valid()) return;
      const record = response?.workspace || response;
      if (record?.id !== item.id) throw new Error('Selected workspace could not be verified.');
      if (blocked(record)) {
        const restricted = { ...item, ...record, can_access: false };
        stopWorkspace();
        setSelected(restricted);
        setDirectory(old => ({ ...old, items: old.items.map(row => row.id === item.id ? restricted : row) }));
        return;
      }
      const manifest = await workspacesApi.access(abort.signal);
      if (!valid()) return;
      if (manifest?.workspace_id !== item.id || !Array.isArray(manifest.permissions) || !Array.isArray(manifest.modules)) throw new Error('Invalid workspace access manifest.');
      const verified = { ...item, ...record, role: manifest.role || item.role, can_access: manifest.can_access === true && record.can_access === true, permissions: manifest.permissions, access_manifest: manifest };
      updateWorkspacePermissions(manifest.permissions);
      setSelected(verified); setDetail(record);
      setDirectory(old => ({ ...old, items: old.items.map(row => row.id === verified.id ? verified : row) }));
      if (blocked(verified)) stopWorkspace();
    } catch (failure) {
      if (valid()) { stopWorkspace(); setError(failure.message || 'Unable to load workspaces.'); }
    } finally { if (valid()) setLoading(false); }
  }, []);
  useEffect(() => {
    reload();
    return () => { generation.current += 1; read.current?.abort(); switchRequest.current?.abort(); resetWorkspace(); };
  }, [reload]);

  useEffect(() => {
    const handler = event => {
      const { code, id } = event.detail || {};
      if (!id) return;
      generation.current++; read.current?.abort();
      setLoading(false); setDetail(null);
      if (code === 'WORKSPACE_INACTIVE' || code === 'WORKSPACE_SUSPENDED') {
        const status = code === 'WORKSPACE_SUSPENDED' ? 'suspended' : 'inactive';
        setSelected(old => old?.id === id ? { ...old, status, can_access: false } : old);
        setDirectory(old => old ? { ...old, items: old.items.map(item => item.id === id ? { ...item, status, can_access: false } : item) } : old);
        setError('');
      } else {
        setSelected(null);
        setError(code === 'WORKSPACE_HEADER_REQUIRED'
          ? 'Workspace header was rejected. Select a workspace again.'
          : code === 'WORKSPACE_403_NONE' ? 'Your account has no available workspaces.'
          : 'Workspace access has changed. Select an available workspace.');
        // Fetch fresh options without automatically switching to a sibling.
        setDirectory(null);
        const version = generation.current;
        const abort = new AbortController(); read.current = abort;
        workspacesApi.list(abort.signal).then(data => {
          if (!abort.signal.aborted && version === generation.current) {
            const fresh = validDirectory(data);
            setDirectory(fresh);
            const row = fresh.items.find(item => item.id === id);
            if (row && blocked(row)) { setSelected(row); setError(''); }
          }
        }).catch(() => {});
      }
    };
    window.addEventListener('bellbee:workspace-error', handler);
    return () => window.removeEventListener('bellbee:workspace-error', handler);
  }, []);

  // While active, check the directory first before making any scoped request. Verify status
  // periodically even if the open module has no polling.
  const activeId = !loading && !error && detail && !blocked(selected) ? selected.id : '';
  useEffect(() => {
    if (!activeId) return;
    const abort = new AbortController(); let running = false;
    const check = async () => {
      if (running || abort.signal.aborted) return;
      running = true;
      try {
        const fresh = validDirectory(await workspacesApi.list(abort.signal));
        if (abort.signal.aborted) return;
        const row = fresh.items.find(item => item.id === activeId);
        if (!row || blocked(row)) {
          stopWorkspace();
          setDirectory(fresh);
          setSelected(row || null);
          setDetail(null);
          setError(row ? '' : 'Workspace access has changed. Select an available workspace.');
          return;
        }
        const response = await workspacesApi.current(abort.signal);
        if (abort.signal.aborted) return;
        const record = response?.workspace || response;
        if (record?.id !== activeId) {
          stopWorkspace(); setDetail(null);
          setError('Selected workspace could not be verified. Refresh workspaces.');
          return;
        }
        if (blocked(record)) {
          const restricted = { ...row, ...record, can_access: false };
          stopWorkspace(); setSelected(restricted); setDetail(null);
          setDirectory({ ...fresh, items: fresh.items.map(item => item.id === activeId ? restricted : item) });
          return;
        }
        const manifest = await workspacesApi.access(abort.signal);
        if (abort.signal.aborted) return;
        if (record?.id !== activeId || manifest?.workspace_id !== activeId || !Array.isArray(manifest.permissions) || !Array.isArray(manifest.modules)) {
          stopWorkspace();
          setDetail(null);
          setError('Selected workspace could not be verified. Refresh workspaces.');
          return;
        }
        if (record.can_access !== true || manifest.can_access !== true || record.status !== 'active') {
          stopWorkspace();
          setSelected(old => ({ ...old, ...record, can_access: false }));
          setDirectory(old => old ? { ...old, items: old.items.map(row => row.id === activeId ? { ...row, ...record, can_access: false } : row) } : old);
          setDetail(null);
        } else {
          updateWorkspacePermissions(manifest.permissions);
          setSelected(old => ({ ...old, ...record, role: manifest.role, permissions: manifest.permissions, access_manifest: manifest }));
          setDirectory({ ...fresh, items: fresh.items.map(item => item.id === activeId ? { ...item, ...record, role: manifest.role, permissions: manifest.permissions, access_manifest: manifest } : item) });
        }
      } catch { /* Central workspace errors already stop access; network failures retry. */ }
      finally { running = false; }
    };
    const timer = setInterval(check, 30000);
    window.addEventListener('focus', check);
    return () => { abort.abort(); clearInterval(timer); window.removeEventListener('focus', check); };
  }, [activeId]);

  async function switchTo(id) {
    if (!isWorkspaceId(id)) throw new Error('Invalid workspace ID.');
    if (switchLock.current) return;
    switchLock.current = true;
    setSwitching(true);
    const controller = new AbortController();
    switchRequest.current = controller;
    try {
      // Account-scoped preference endpoint; no X-Workspace-Id is sent.
      await workspacesApi.saveLastSelected(id, controller.signal);
      if (controller.signal.aborted) return;
      generation.current += 1;
      read.current?.abort();
      stopWorkspace();
      // Reload the directory from the server; never trust a stale local preference.
      window.location.replace('/dashboard');
    } finally {
      switchLock.current = false;
      if (!controller.signal.aborted) setSwitching(false);
    }
  }
  const value = { directory, selected, loading, switching, error, notice, reload, switchTo };
  const ready = !loading && !error && detail && !blocked(selected);
  return <WorkspaceContext.Provider value={value}>
    {ready ? <WorkspaceAuthScope key={JSON.stringify([selected.id,selected.access_manifest?.membership_version,selected.access_manifest?.permissions])} workspace={selected} workspaces={directory.items}>
      {children}
    </WorkspaceAuthScope> : <main className="bb-workspace-gate">
      <section className="bb-workspace-gate-card">
        <h1>{loading ? 'Loading workspaces…' : selected?.status === 'suspended' ? 'Workspace suspended' : selected?.status === 'inactive' ? 'Workspace inactive' : selected && blocked(selected) ? 'Workspace access blocked' : 'Choose a workspace'}</h1>
        {loading ? <p role="status">Checking your workspace access.</p> : <>
          {error && <p role="alert">{error}</p>}
          {selected && blocked(selected) && <p>{selected.name} is unavailable. Your account remains signed in. You can switch to another workspace.</p>}
          {!directory?.items?.length && !error && <p>No workspaces are available for your account.</p>}
          <WorkspaceControls />
          <p><a href="/organizations">Organization & team</a> · <a href="/team-invitations">Invitations</a></p>
          <div className="bb-workspace-gate-actions">
            <button className="dp-secondary-button" disabled={switching} onClick={reload}>Refresh workspaces</button>
            <button className="dp-secondary-button" disabled={signingOut || switching} onClick={async () => {
              setSigningOut(true); try { await signOut(); } catch (failure) { setError(failure.message); } finally { setSigningOut(false); }
            }}>Sign out</button>
          </div>
        </>}
      </section>
    </main>}
  </WorkspaceContext.Provider>;
}