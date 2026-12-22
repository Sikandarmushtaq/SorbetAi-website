// Shared helpers for workspace and platform inboxes. Use backend metadata only.
export const MEDIA_KINDS = Object.freeze(['image', 'video', 'audio', 'document', 'sticker']);
const OUTBOUND_KINDS = MEDIA_KINDS.filter(kind => kind !== 'sticker');

export function isMediaMessage(message) {
  return MEDIA_KINDS.includes(message?.message_type) || Boolean(message?.attachment?.id);
}

export function messageCaption(message) {
  const text = typeof message?.text === 'string' ? message.text : '';
  return isMediaMessage(message) && text.trim() === `[${message.message_type}]` ? '' : text;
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
export function mergeAttachment(previous, incoming) {
  if (incoming === undefined) return previous;
  if (previous?.id && previous.id === incoming?.id &&
      !isPendingMedia(previous) && isPendingMedia(incoming)) return previous;
  return incoming;
}

// GET the exact existing message (not only new messages after the latest seq).
export function mediaRefreshQuery(seq) {
  if (!Number.isInteger(seq) || seq < 1) throw new Error('Invalid message sequence.');
  return seq > 1 ? { after_seq: seq - 1, limit: 1 } : { before_seq: seq + 1, limit: 1 };
}