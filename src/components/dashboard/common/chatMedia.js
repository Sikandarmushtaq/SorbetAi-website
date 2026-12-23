// Shared helpers for workspace and platform inboxes. Use backend metadata only.
export const MEDIA_KINDS = Object.freeze(['image', 'video', 'audio', 'document', 'sticker']);
const OUTBOUND_KINDS = MEDIA_KINDS.filter(kind => kind !== 'sticker');

// The new array is authoritative. Only legacy messages lacking the array
// fall back to the old primary attachment field.
export function getMessageAttachments(message) {
  const source = Array.isArray(message?.attachments)
    ? message.attachments
    : message?.attachment?.id ? [message.attachment] : [];
  const unique = [...new Map(source.filter(item => item?.id).map(item => [item.id, item])).values()];
  return unique.map((item, order) => ({ item, order })).sort((a, b) => {
    const ai = Number.isInteger(a.item.attachment_index) ? a.item.attachment_index : Number.MAX_SAFE_INTEGER;
    const bi = Number.isInteger(b.item.attachment_index) ? b.item.attachment_index : Number.MAX_SAFE_INTEGER;
    return ai - bi || a.order - b.order;
  }).map(entry => entry.item);
}

export function isMediaMessage(message) {
  return MEDIA_KINDS.includes(message?.message_type) || getMessageAttachments(message).length > 0;
}

export function messageCaption(message) {
  const text = typeof message?.text === 'string' ? message.text : '';
  const attachments = getMessageAttachments(message);
  if (!attachments.length) return text;
  const labels = new Set(attachments.flatMap(item => [item.kind, item.provider_attachment_type])
    .filter(value => typeof value === 'string').map(value => value.toLowerCase()));
  if (labels.has('document')) labels.add('file');
  if (typeof message.message_type === 'string') labels.add(message.message_type.toLowerCase());
  let removed = false;
  const caption = text.replace(/\[([a-z0-9_]+)\]/gi, (token, label) => {
    if (!labels.has(label.toLowerCase())) return token;
    removed = true;
    return '';
  });
  // Leave untouched captions (including line breaks) exactly as authored.
  return removed ? caption.replace(/[ \t]{2,}/g, ' ').trim() : text;
}

// Prefer the actual name; the API already resolves provider original_filename.
const MIME_LABELS = {
  'application/pdf': 'PDF',
  'text/plain': 'Text file',
  'text/csv': 'CSV',
  'text/markdown': 'Markdown',
  'application/msword': 'Word document',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word document',
  'application/vnd.ms-excel': 'Excel spreadsheet',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Excel spreadsheet',
  'image/gif': 'GIF image',
  'image/jpeg': 'JPEG image',
  'image/png': 'PNG image',
  'image/webp': 'WebP image',
};

export function attachmentName(attachment, downloadName) {
  const explicit = (typeof attachment?.file_name === 'string' && attachment.file_name.trim()) ||
    (typeof downloadName === 'string' && downloadName.trim());
  if (explicit) return explicit;
  if (attachment?.kind === 'sticker') return 'Sticker';
  const mime = String(attachment?.mime_type || '').toLowerCase().split(';')[0].trim();
  if (MIME_LABELS[mime]) return MIME_LABELS[mime];
  return ({ image: 'Image', video: 'Video', audio: 'Audio' })[attachment?.kind] || 'Attachment';
}

export function needsMediaPoll(message) {
  return getMessageAttachments(message).some(isPendingMedia);
}

export function fileKind(file) {
  const mime = String(file?.type || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  const name = String(file?.name || '').toLowerCase();
  if (!mime || mime === 'application/octet-stream') {
    if (/\.(png|jpe?g|webp|gif|bmp|heic|heif)$/.test(name)) return 'image';
    if (/\.(mp4|mov|webm|m4v|3gp)$/.test(name)) return 'video';
    if (/\.(mp3|wav|ogg|opus|m4a|aac|flac)$/.test(name)) return 'audio';
  }
  return 'document';
}

export function formatFileSize(size) {
  if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 ** 2) return `${(size / 1024).toFixed(size < 10240 ? 1 : 0)} KB`;
  return `${(size / 1024 ** 2).toFixed(1)} MB`;
}

export function validateStoredAttachment(attachment) {
  if (!attachment?.id || attachment.state !== 'stored' || !OUTBOUND_KINDS.includes(attachment.kind)) {
    throw new Error('The file is not ready to send. Please retry the attachment upload.');
  }
  return attachment;
}

// No direct Meta URL, access token or signed URL is persisted.
export function signedSource(result, now = Date.now()) {
  let url;
  try { url = new URL(result?.url); } catch { throw new Error('Invalid media link.'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) || url.username || url.password) {
    throw new Error('Invalid media link.');
  }
  const seconds = Number(result?.expires_in);
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('Media link expiration is missing.');
  return { url: url.href, expiresAt: now + seconds * 1000 };
}

export function isFreshSource(source) {
  return Boolean(source?.url && Date.now() < source.expiresAt - 1000);
}

export function isPendingMedia(attachment) {
  return ['pending', 'downloading'].includes(attachment?.state);
}

// Avoid replacing a completed attachment with a stale incremental response.
// Merge metadata per stable ID, not by position in the message.
export function mergeAttachment(previous, incoming) {
  if (incoming === undefined) return previous;
  if (!incoming || !previous?.id || previous.id !== incoming.id) return incoming;
  if ((!isPendingMedia(previous) && isPendingMedia(incoming)) ||
      (previous.state === 'downloading' && incoming.state === 'pending')) {
    return previous;
  }
  return { ...previous, ...incoming };
}

export function mergeMessageAttachments(previous, incoming) {
  const old = getMessageAttachments(previous);
  const byId = new Map(old.map(item => [item.id, item]));
  let all;
  if (Array.isArray(incoming?.attachments)) {
    // Full array from the new contract. Never carry phantom rows into it.
    all = getMessageAttachments(incoming).map(item => mergeAttachment(byId.get(item.id), item));
  } else if (incoming?.attachment?.id) {
    // Compatibility with the primary-only response during a rolling deployment.
    const item = incoming.attachment;
    const updated = mergeAttachment(byId.get(item.id), item);
    all = byId.has(item.id)
      ? old.map(current => current.id === item.id ? updated : current)
      : [updated, ...old];
  } else {
    all = old;
  }
  const attachments = getMessageAttachments({ attachments: all });
  return { attachments, attachment: attachments[0] || null };
}

// GET the exact existing message (not only new messages after the latest seq).
export function mediaRefreshQuery(seq) {
  if (!Number.isInteger(seq) || seq < 1) throw new Error('Invalid message sequence.');
  return seq > 1 ? { after_seq: seq - 1, limit: 1 } : { before_seq: seq + 1, limit: 1 };
}