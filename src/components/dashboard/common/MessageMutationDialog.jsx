import { useEffect, useState } from 'react';
import { Modal } from './DashboardUI';
import { DELETE_EVERYONE_CONFIRMATION, revisionError } from './messageRevisions';
import { textSize } from './staffMedia';

export default function MessageMutationDialog({ action, message, gates, busy, onClose, onMutate, loadRevisions }) {
  const [value, setValue] = useState(message.text || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [revisions, setRevisions] = useState(null);
  const [retry, setRetry] = useState(0);
  const edit = action === 'edit';
  const history = action === 'revisions';
  const limit = gates.maxText;
  const count = textSize(value, gates.textUnit);
  const valid = Boolean(value.trim()) && (limit == null || count <= limit);
  useEffect(() => {
    if (!history) return;
    let live = true;
    const controller = new AbortController();
    setRevisions(null);
    setError('');
    Promise.resolve().then(() => loadRevisions(controller.signal)).then(data => {
      if (!live) return;
      if (!Array.isArray(data?.items)) throw new Error('Invalid revision history.');
      setRevisions(data.items);
    }).catch(failure => { if (live && !controller.signal.aborted) setError(revisionError(failure)); });
    return () => { live = false; controller.abort(); };
  }, [history, loadRevisions, retry]);
  async function submit(event) {
    event?.preventDefault();
    if (saving || busy || (edit && !valid)) return;
    setSaving(true);
    setError('');
    try { if (await onMutate(action, value.trim())) onClose(); }
    catch (failure) { setError(revisionError(failure)); }
    finally { setSaving(false); }
  }
  return <Modal title={history ? 'Message revision history' : edit ? 'Edit message' : 'Delete for everyone?'}
    description={history ? 'Previous message text, oldest first.' : edit ? 'The visitor will see the updated message.' : DELETE_EVERYONE_CONFIRMATION}
    error={error} onClose={() => { if (!saving) onClose(); }}
    footer={<>
      <button type="button" className="dp-secondary-button" disabled={saving} onClick={onClose}>{history ? 'Close' : 'Cancel'}</button>
      {history && error && <button type="button" className="dp-primary-button" onClick={() => setRetry(n => n + 1)}>Retry</button>}
      {!history && <button type="button" className={edit ? 'dp-primary-button' : 'bb-revision-danger'} disabled={saving || busy || (edit && !valid)} onClick={submit}>{saving ? 'Saving…' : edit ? 'Save changes' : 'Delete for everyone'}</button>}
    </>}>
    {edit && <form className="bb-revision-form" onSubmit={submit}>
      <label htmlFor="bb-revision-text">Message</label>
      <textarea id="bb-revision-text" rows={4} value={value} onChange={event => setValue(event.target.value)} disabled={saving || busy} autoFocus />
      {limit != null && <small className={count > limit ? 'bb-revision-error' : ''}>{count} / {limit} {gates.textUnit || 'characters'}</small>}
    </form>}
    {history && <div className="bb-revision-history">
      {!revisions && !error && <p role="status">Loading history…</p>}
      {revisions?.length === 0 && <p>No revisions.</p>}
      {revisions?.map(item => <article key={item.id}>
        <strong>{item.action === 'delete' ? 'Deleted' : 'Edited'}</strong>
        <small>{item.actor_name || 'Staff'} · {new Date(item.created_at).toLocaleString()}</small>
        <p>{item.previous_text}</p>
      </article>)}
    </div>}
  </Modal>;
}