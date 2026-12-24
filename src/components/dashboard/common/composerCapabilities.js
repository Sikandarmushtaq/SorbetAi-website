// Shared staff inbox policy. No channel-specific assumptions or optimistic defaults.
const MEDIA_TYPES = ['image', 'document', 'audio', 'video'];

export function composerCapabilities(conversation, permitted = true) {
  const capabilities = conversation?.capabilities;
  const ready = Array.isArray(capabilities?.supported_message_types) &&
    ['can_send_text', 'can_send_attachments', 'can_send_templates', 'can_send_typing']
      .every(key => typeof capabilities[key] === 'boolean');
  const types = ready ? capabilities.supported_message_types : [];
  const human = conversation?.status === 'active' && conversation.control_mode === 'human_active';
  const allowed = ready && human && permitted;
  const mediaSupported = types.some(type => MEDIA_TYPES.includes(type));
  return {
    ready, human, types, mediaSupported,
    editMessages: Boolean(allowed && capabilities?.can_edit_messages === true),
    editWindowMinutes: Number.isFinite(capabilities?.edit_window_minutes) && capabilities.edit_window_minutes > 0 ? capabilities.edit_window_minutes : 0,
    deleteForEveryone: Boolean(permitted && capabilities?.can_delete_for_everyone === true),
    undoSeconds: Number.isFinite(capabilities?.undo_send_seconds) && capabilities.undo_send_seconds > 0 ? capabilities.undo_send_seconds : 0,
    limits: capabilities?.attachment_limits || {},
    captions: Array.isArray(capabilities?.caption_message_types) ? capabilities.caption_message_types : [],
    maxText: Number.isFinite(capabilities?.max_text_length) ? capabilities.max_text_length : null,
    textUnit: capabilities?.max_text_unit || null,
    text: Boolean(allowed && capabilities.can_send_text && types.includes('text')),
    attachments: Boolean(allowed && capabilities.can_send_attachments && mediaSupported),
    templates: Boolean(allowed && capabilities.can_send_templates && types.includes('template')),
    typing: Boolean(allowed && capabilities.can_send_typing),
    takeover: Boolean(permitted && conversation?.status === 'active' && conversation.control_mode !== 'human_active'),
    accept: Boolean(permitted && conversation?.status === 'active' && conversation.control_mode === 'awaiting_human'),
  };
}

export function canSendMessageType(gates, type) {
  if (!gates.types.includes(type)) return false;
  if (type === 'text') return gates.text;
  if (type === 'template') return gates.templates;
  return MEDIA_TYPES.includes(type) && gates.attachments;
}

export function composerNotice(gates) {
  if (!gates.ready) return 'Composer capabilities unavailable. Refresh the conversation.';
  if (!gates.human) return '';
  if (!gates.text && gates.templates) return 'Free-form replies are unavailable. Use an approved template.';
  if (!gates.text && !gates.attachments) return 'Messaging is currently unavailable for this conversation.';
  if (!gates.mediaSupported) return 'This channel does not support file attachments.';
  if (!gates.attachments) return 'File attachments are currently unavailable.';
  return '';
}

// Action responses are authoritative; if a response omits capabilities, fail
// closed until detail polling confirms them again. Never inherit stale flags.
export function mergeComposerAction(previous, incoming) {
  return { ...previous, ...incoming, capabilities: incoming?.capabilities ?? null };
}