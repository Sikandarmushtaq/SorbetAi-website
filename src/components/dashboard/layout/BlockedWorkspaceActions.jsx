import { useEffect, useState } from 'react';
import { activateWorkspace, stopRestrictedWorkspace } from '../../../services/workspaceScope';
import { workspacesApi } from '../../../services/dashboard/workspaces.api';
import AdvertisingPage from '../../../Pages/dashboard/pages/AdvertisingPage';
import SupportPage from '../../../Pages/dashboard/pages/SupportPage';

// The restricted manifest has empty permissions even for an owner. Verify
// membership via its documented any-status route; support itself checks support:use.
export default function BlockedWorkspaceActions({ workspace }) {
  const [manifest, setManifest] = useState(null);
  const [section, setSection] = useState('');
  const [error, setError] = useState('');
  const id = workspace.id;
  useEffect(() => {
    const abort = new AbortController();
    activateWorkspace(id, true);
    workspacesApi.access(abort.signal).then(value => {
      if (abort.signal.aborted) return;
      if (value?.workspace_id !== id || value.can_access !== false) throw new Error('Refresh workspace access before continuing.');
      setManifest(value);
    }).catch(e => { if (!abort.signal.aborted) setError(e.message); });
    return () => { abort.abort(); stopRestrictedWorkspace(id); };
  }, [id]);
  return <div style={{display:'grid',gap:12}}>
    {error && <p role="alert">{error}</p>}
    {manifest && <div className="bb-workspace-gate-actions">
      <button className="dp-secondary-button" onClick={() => setSection(section === 'support' ? '' : 'support')}>Support tickets</button>
      {manifest.features?.advertising_restricted_management === true && <button className="dp-secondary-button" onClick={() => setSection(section === 'advertising' ? '' : 'advertising')}>Manage ad connections</button>}
    </div>}
    {manifest && section === 'support' && <SupportPage restricted />}
    {manifest && section === 'advertising' && <AdvertisingPage restricted />}
  </div>;
}
