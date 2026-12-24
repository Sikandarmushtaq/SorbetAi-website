// Message revision fields are authoritative. A late poll cannot restore deleted text.
export const DELETED_MESSAGE_TEXT = 'This message was deleted';
export const DELETE_EVERYONE_CONFIRMATION = "Delete this message for everyone? The visitor will see that a message was deleted. This can't be undone. If this is an order receipt, it cannot be sent again for the same order.";
const epoch = value => { const number = Date.parse(value || ''); return Number.isFinite(number) ? number : 0; };
export function editDeadline(message, gates) {
  const created = epoch(message?.created_at);
  return created && gates.editWindowMinutes > 0 ? created + gates.editWindowMinutes * 60000 : 0;
}
export function messageActionPermissions(message, gates, userId, canReply, canManage, now = Date.now()) {
  const own = Boolean(userId && message?.sender_user_id && String(userId) === String(message.sender_user_id));
  const valid = Boolean(message?.id);
  const live = valid && !message.deleted_at && !message.is_notice;
  return {
    edit: Boolean(live && canReply && gates.editMessages && message.role === 'agent' && message.message_type === 'text' && own && editDeadline(message, gates) > now),
    deleteEveryone: Boolean(live && canReply && gates.deleteForEveryone && (own || (canManage && ['agent', 'assistant'].includes(message.role)))),
    revisions: Boolean(valid && canManage && (message.edited_at || message.deleted_at)),
  };
}
export function revisionError(error) {
  const reason = error?.errors?.[0]?.message;
  if (error?.code === 'CONVERSATION_409_STATE') return ({
    edit_window_closed: 'This message can no longer be edited.',
    message_deleted: 'This message was deleted.',
    not_supported_on_channel: "Messages on this channel cannot be changed.",
  })[reason] || 'This message can no longer be changed.';
  if (error?.code === 'CONVERSATION_409_NOT_SENDABLE') return ({
    control_ai_active: 'Take over the conversation first.',
    conversation_closed: 'This conversation is closed.',
    text_too_long: 'This message is too long.',
    invalid_text: 'This message is empty or invalid.',
  })[reason] || 'This message cannot be changed right now.';
  if (Number(error?.status) === 403 || error?.code === 'AUTH_403') return "You can't change or view this message.";
  if (Number(error?.status) === 404 || error?.code === 'CONVERSATION_404') return 'The message no longer exists or you no longer have access to this conversation.';
  if (Number(error?.status) === 422 || error?.code === 'VALIDATION_422') return 'Check the message text and try again.';
  return error?.message || 'Unable to process the message.';
}

// Retain current revision data on stale responses, without discarding unrelated
// delivery/metadata updates. Deleted content is never rehydrated.
export function protectRevision(previous, incoming) {
  if (!incoming) return incoming;
  if (previous?.deleted_at || (epoch(previous?.edited_at) > epoch(incoming.edited_at) && !incoming.deleted_at)) {
    const fields = ['text', 'images', 'blocks', 'edited_at', 'deleted_at', 'attachment', 'attachments'];
    return { ...incoming, ...Object.fromEntries(fields.filter(key => key in previous).map(key => [key, previous[key]])) };
  }
  return incoming;
}
export function sanitizeDeleted(message) {
  return message?.deleted_at ? { ...message, text: DELETED_MESSAGE_TEXT, images: [], blocks: [], attachment: null, attachments: [] } : message;
}
// Only replace already-visible IDs. Never append changes, or move the sequence cursor.
export function applyChangedMessages(loaded, changed, mergeOne = (old, next) => sanitizeDeleted(protectRevision(old, next))) {
  if (!Array.isArray(changed) || !changed.length) return loaded;
  const byId = new Map();
  for (const item of changed) if (item?.id) byId.set(item.id, protectRevision(byId.get(item.id), item));
  if (!loaded.some(item => byId.has(item.id))) return loaded;
  return loaded.map(old => {
    const next = byId.get(old.id);
    return next ? { ...mergeOne(old, next), id: old.id, seq: old.seq } : old;
  });
}
export function mergeVisitorMessages(old, incoming, changed) {
  const map = new Map(old.map(item => [item.id, item]));
  for (const item of incoming || []) {
    if (!item?.id) continue;
    map.set(item.id, sanitizeDeleted(protectRevision(map.get(item.id), item)));
  }
  const loaded = [...map.values()].sort((a, b) => Number(a.seq) - Number(b.seq));
  return applyChangedMessages(loaded, changed);
}