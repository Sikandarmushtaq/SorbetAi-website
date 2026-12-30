import { useOptionalDashboardToast } from "../components/dashboard/common/DashboardToastProvider";
import BlockedWorkspaceActions from '../components/dashboard/layout/BlockedWorkspaceActions';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth, WorkspaceAuthScope } from './AuthContext';
import { workspacesApi } from '../services/dashboard/workspaces.api';
import { activateWorkspace, updateWorkspacePermissions, resetWorkspace, stopWorkspace, isWorkspaceId } from '../services/workspaceScope';
import { connectNotificationSocket } from '../services/dashboard/notificationSocket';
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
  const { signOut, user, syncUser } = useAuth();
  const toast = useOptionalDashboardToast();
  const userId = user?.id;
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
  const selection = useRef(null);
  selection.current = { selected, detail };
  const subscribers = useRef(new Set());
  const [socketStatus, setSocketStatus] = useState('disconnected');
  const [recoveryRevision, setRecoveryRevision] = useState(0);
  const [accessRevision, setAccessRevision] = useState(0);
  const subscribeSocket = useCallback(listener => {
    const listeners = subscribers.current;
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, []);
  const emitSocket = useCallback((type, data) => {
    subscribers.current.forEach(listener => listener(type, data));
  }, []);
  const accessVersions = useRef(new Map());
  const reload = useCallback(async (message = '', options = {}) => {
    setNotice(typeof message === 'string' ? message : '');
    const version = ++generation.current;
    read.current?.abort();
    const abort = new AbortController(); read.current = abort;
    const valid = () => version === generation.current && !abort.signal.aborted;
    const previous = selection.current;
    const preserve = options.preserve === true;
    // Keep the selected workspace, including a blocked default, during access sync.
    const previousId = preserve ? previous?.selected?.id : null;
    resetWorkspace(); setLoading(true); setDetail(null); setError('');
    try {
      const data = validDirectory(await workspacesApi.list(abort.signal));
      if (!valid()) return;
      setDirectory(data);
      const item = previousId ? data.items.find(row => row.id === previousId) || null : defaultWorkspace(data.items);
      setSelected(item);
      // A disabled member or non-active workspace must never bootstrap scoped APIs.
      if (!item || blocked(item)) return;
      activateWorkspace(item.id);
      // The directory is authoritative for accessibility. A currently verified
      // workspace only needs its fresh access manifest; a newly accessible one
      // must bootstrap its current workspace detail as usual.
      const cached = options.targeted && previous?.detail?.id === item.id
        ? { ...previous.detail, ...item } : null;
      const response = cached || await workspacesApi.current(abort.signal);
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
      if (blocked(verified)) stopWorkspace();
      else updateWorkspacePermissions(manifest.permissions);
      setSelected(verified); setDetail(record);
      setDirectory(old => ({ ...old, items: old.items.map(row => row.id === verified.id ? verified : row) }));
    } catch (failure) {
      if (valid()) { stopWorkspace(); setError(failure.message || 'Unable to load workspaces.'); }
    } finally {
      if (valid()) {
        setLoading(false);
        if (options.targeted) setAccessRevision(value => value + 1);
        if (options.reconnect) setRecoveryRevision(value => value + 1);
      }
    }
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


  // The account's socket must survive the active dashboard unmount, including
  // when a member is disabled and has no accessible workspace.
  useEffect(() => {
    if (!userId) return;
    const versions = accessVersions.current;
    versions.clear();
    const actions = new Set(['enabled', 'disabled', 'removed', 'role_changed', 'permissions_changed', 'accepted']);
    const synchronize = (reconnect = false) => reload('', { preserve: true, targeted: true, reconnect });
    return connectNotificationSocket({
      userId,
      onStatus: setSocketStatus,
      onBadge: count => emitSocket('badge', count),
      onNotification: notification => emitSocket('notification', notification),
      onTyping: message => emitSocket('typing', message),
      onAdsSyncUpdated: message => emitSocket('ads-sync', message),
      onSocialEvent: message => emitSocket('social', message),
      onReconnect: reconnected => {
        if (reconnected) { synchronize(true); syncUser().catch(() => {}); }
      },
      onMembershipAccessChanged: event => {
        if (event.user_id !== userId || !actions.has(event.action) ||
            !isWorkspaceId(event.organization_id) || !isWorkspaceId(event.member_id) ||
            !Number.isInteger(event.version) ||
            !['active', 'disabled', 'removed'].includes(event.status) ||
            !['owner', 'admin', 'member'].includes(event.role) ||
            (event.workspace_ids !== undefined &&
              (!Array.isArray(event.workspace_ids) ||
                !event.workspace_ids.every(isWorkspaceId)))) return;
        // The live membership-level event (including enabled/disabled) can
        // omit workspace_ids. Without IDs, reconcile the authoritative
        // directory and selected workspace access instead of skipping it.
        const workspaceIds = event.workspace_ids ?? [];
        const key = event.organization_id + ':' + event.member_id;
        if ((versions.get(key) ?? -1) >= event.version) return;
        versions.set(key, event.version);
        if (event.action === 'accepted') {
          syncUser().catch(() => {});
          synchronize();
          return;
        }
        // A change to a different organization must not interrupt the open one.
        // Refresh the directory so new/removed grants appear in the selector.
        const current = selection.current?.selected;
        const otherOrganization = current?.organization_id &&
          current.organization_id !== event.organization_id;
        const otherGrant = event.action === 'permissions_changed' &&
          workspaceIds.length > 0 && current &&
          !workspaceIds.includes(current.id);
        if (selection.current?.detail && (otherOrganization || otherGrant)) {
          const version = generation.current;
          workspacesApi.list().then(data => {
            if (version !== generation.current) return;
            const fresh = validDirectory(data);
            const row = fresh.items.find(item => item.id === current.id);
            if (!row || blocked(row) || row.role !== current.role) {
              synchronize();
              return;
            }
            setDirectory({ ...fresh, items: fresh.items.map(item =>
              item.id === current.id ? { ...current, ...item } : item) });
          }).catch(() => {});
          return;
        }
        // Fail closed immediately while verifying the new effective permissions.
        // The payload does not include the manifest or all accessible workspaces.
        synchronize();
      },
    });
  }, [userId, reload, emitSocket, syncUser]);

  // While active, check the directory first before making any scoped request. Verify status
  // periodically even if the open module has no polling.
  const activeId = !loading && !error && detail && !blocked(selected) ? selected.id : '';
  useEffect(() => {
    if (!activeId) return;
    const abort = new AbortController(); let running = false;
    const check = async () => {
      if (running || abort.signal.aborted) return;
      running = true;
      const version = generation.current;
      const stale = () => abort.signal.aborted || version !== generation.current;
      try {
        const fresh = validDirectory(await workspacesApi.list(abort.signal));
        if (stale()) return;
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
        if (stale()) return;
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
        if (stale()) return;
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

  useEffect(() => {
    if (loading || !directory || !selected) return;
    try {
      const key = "bellbee:workspace-selection-feedback";
      const pending = JSON.parse(sessionStorage.getItem(key) || "null");
      if (!pending) return;
      sessionStorage.removeItem(key);
      if (pending.userId !== user?.id || pending.id !== selected.id || Date.now() > pending.expires) return;
      if (pending.created) toast?.success("Workspace created", selected.name);
      else if (blocked(selected)) toast?.info("Workspace preference saved", "This workspace is currently unavailable.");
      else toast?.success("Workspace selected", selected.name);
    } catch { /* Session storage is optional. */ }
  }, [directory, selected, loading, user?.id, toast]);

  async function switchTo(id, created = false) {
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
      try { sessionStorage.setItem("bellbee:workspace-selection-feedback", JSON.stringify({ id, userId: user?.id, created, expires: Date.now()+60000 })); } catch { /* Preference is already saved on the server. */ }
      window.location.replace('/dashboard');
    } finally {
      switchLock.current = false;
      if (!controller.signal.aborted) setSwitching(false);
    }
  }
  const value = { directory, selected, loading, switching, error, notice, reload, switchTo, subscribeSocket, socketStatus, recoveryRevision, accessRevision };
  const ready = !loading && !error && detail && !blocked(selected);
  return <WorkspaceContext.Provider value={value}>
    {ready ? <WorkspaceAuthScope key={JSON.stringify([selected.id,selected.role,selected.access_manifest?.membership_version,selected.access_manifest?.permissions,selected.access_manifest?.modules,selected.access_manifest?.features])} workspace={selected} workspaces={directory.items}>
      {children}
    </WorkspaceAuthScope> : <main className="bb-workspace-gate">
      <section className="bb-workspace-gate-card">
        <h1>{loading ? 'Loading workspaces…' : selected?.status === 'suspended' ? 'Workspace suspended' : selected?.status === 'inactive' ? 'Workspace inactive' : selected && blocked(selected) ? 'Workspace access blocked' : 'Choose a workspace'}</h1>
        {loading ? <p role="status">Checking your workspace access.</p> : <>
          {error && <p role="alert">{error}</p>}
          {selected && blocked(selected) && <p>{selected.name} is unavailable. Your account remains signed in. You can switch to another workspace.</p>}
          {!directory?.items?.length && !error && <p>No workspaces are available for your account.</p>}
          <WorkspaceControls />
          {selected && ['inactive','suspended'].includes(selected.status) && <BlockedWorkspaceActions key={selected.id + selected.status} workspace={selected} />}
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