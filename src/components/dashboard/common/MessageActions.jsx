import { useCallback, useEffect, useRef, useState } from 'react';
import { MoreHorizontal, RotateCcw, Trash2, Pencil, History } from 'lucide-react';
import './MessageActions.css';
import { editDeadline, messageActionPermissions } from './messageRevisions';
import MessageMutationDialog from './MessageMutationDialog';

export default function MessageActions({ seconds, busy, onUndo, onDelete, message, gates = {}, userId, canReply = false, canManage = false, onMutate, onRevisions }) {
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState('');
  const [, tick] = useState(0);
  const permissions = messageActionPermissions(message, gates, userId, canReply, canManage);
  const loadRef = useRef(onRevisions);
  loadRef.current = onRevisions;
  const loadRevisions = useCallback(signal => loadRef.current(signal), []);
  const deadline = editDeadline(message, gates);
  useEffect(() => {
    const remaining = deadline - Date.now();
    if (!permissions.edit || remaining <= 0) return undefined;
    const timer = setTimeout(() => tick(value => value + 1), Math.min(remaining + 25, 2147483647));
    return () => clearTimeout(timer);
  }, [deadline, permissions.edit]);
  const choose = next => { setOpen(false); setAction(next); };
  return <div className="bb-message-actions">
    {seconds > 0 && !message?.deleted_at && <button type="button" className="bb-message-undo" disabled={busy} onClick={onUndo}><RotateCcw size={13} /> Undo ({seconds}s)</button>}
    <div className="bb-message-menu">
      <button type="button" className="bb-message-more" title="Message actions" aria-label="Message actions" aria-expanded={open} disabled={busy} onClick={() => setOpen(value => !value)}><MoreHorizontal size={17} /></button>
      {open && <div className="bb-message-options">
        {permissions.edit && <button type="button" disabled={busy} onClick={() => choose('edit')}><Pencil size={13} /> Edit message</button>}
        {permissions.revisions && <button type="button" disabled={busy} onClick={() => choose('revisions')}><History size={13} /> View original</button>}
        <button type="button" className="bb-message-delete" disabled={busy} onClick={() => { setOpen(false); onDelete(); }}><Trash2 size={13} /> Delete for me</button>
        {permissions.deleteEveryone && <button type="button" className="bb-message-delete" disabled={busy} onClick={() => choose('deleteEveryone')}><Trash2 size={13} /> Delete for everyone</button>}
      </div>}
    </div>
    {action && message && (action !== 'revisions' || permissions.revisions) && <MessageMutationDialog key={action} action={action} message={message} gates={gates} busy={busy || (action !== 'revisions' && !permissions[action])} onClose={() => setAction('')} onMutate={onMutate} loadRevisions={loadRevisions} />}
  </div>;
}

export function RestoredDrafts({ items, busy, onRestore, onDiscard }) {
  if (!items.length) return null;
  return <div className="bb-restored-drafts">
    {items.map(item => <div className="bb-restored-draft" key={item.message_id}>
      <span>Undone {item.message_type === 'template' ? 'template' : item.attachment ? 'attachment' : 'message'} · {item.attachment?.file_name || item.template_name || item.text || 'Ready to restore'}</span>
      <button type="button" disabled={busy} onClick={() => onRestore(item)}>Restore draft</button>
      <button type="button" disabled={busy} onClick={() => { if (window.confirm('Discard this recovered draft?')) onDiscard(item.message_id); }}>Discard</button>
    </div>)}
  </div>;
}