// Shared outbound staff media contract. No channel-specific UI policy.
import { canSendMessageType } from './composerCapabilities';
import { formatFileSize, validateStoredAttachment } from './chatMedia';

const KINDS = ['image', 'document', 'audio', 'video'];
const voiceFiles = new WeakSet();
export const markVoiceFile = file => { voiceFiles.add(file); return file; };
export const isVoiceFile = file => Boolean(file && (file.restoredAttachment?.voice || voiceFiles.has(file)));
const aliases = { 'audio/x-m4a': 'audio/mp4', 'audio/x-wav': 'audio/wav' };
const extensions = { 'image/jpeg': ['.jpg','.jpeg'], 'image/png': ['.png'], 'application/pdf': ['.pdf'], 'audio/mp4': ['.m4a'], 'audio/wav': ['.wav'], 'audio/mpeg': ['.mp3'], 'audio/ogg': ['.ogg','.opus'], 'audio/webm': ['.webm'], 'audio/aac': ['.aac'], 'audio/amr': ['.amr'], 'video/mp4': ['.mp4'], 'video/3gpp': ['.3gp'] };
const mime = value => { const clean = String(value || '').toLowerCase().split(';')[0].trim(); return aliases[clean] || clean; };
export const textSize = (value, unit) => unit === 'bytes' ? new TextEncoder().encode(value.trim()).length : [...value.trim()].length;
export function mediaKinds(gates) {
  return KINDS.filter(kind => canSendMessageType(gates, kind) && gates.limits[kind]?.mime_types?.length && Number.isFinite(gates.limits[kind].max_bytes) && gates.limits[kind].max_bytes > 0);
}
export function acceptFiles(gates) {
  return [...new Set(mediaKinds(gates).flatMap(kind => gates.limits[kind].mime_types.flatMap(type => [type, ...(extensions[mime(type)] || [])])))].join(',');
}
export function pickKind(file, gates) {
  if (file?.restoredAttachment) return canSendMessageType(gates, file.restoredAttachment.kind) ? file.restoredAttachment.kind : null;
  const allowed = mediaKinds(gates);
  if (isVoiceFile(file)) return allowed.includes('audio') ? 'audio' : null;
  const type = mime(file?.type);
  const known = type && type !== 'application/octet-stream';
  if (known) return allowed.find(kind => gates.limits[kind].mime_types.some(value => mime(value) === type)) || null;
  const name = String(file?.name || '').toLowerCase();
  return allowed.find(kind => gates.limits[kind].mime_types.some(value => (extensions[mime(value)] || []).some(ext => name.endsWith(ext)))) || null;
}
export function canPickFile(file, gates) {
  if (file?.restoredAttachment) return Boolean(pickKind(file, gates));
  return Boolean(file && (pickKind(file, gates) || ((!mime(file.type) || mime(file.type) === 'application/octet-stream') && mediaKinds(gates).length)));
}
export function fileProblem(file, gates) {
  if (!file?.size) return 'This file is empty.';
  if (!canPickFile(file, gates)) return 'This file type cannot be sent.';
  const kind = pickKind(file, gates);
  const max = kind ? gates.limits[kind].max_bytes : Math.max(...mediaKinds(gates).map(k => gates.limits[k].max_bytes));
  if (file.size > max) return 'This file is too large. Maximum: ' + formatFileSize(max) + '.';
  return '';
}
export async function checkFile(file, gates) {
  const problem = fileProblem(file, gates);
  if (problem) throw new Error(problem);
  const max = gates.limits[pickKind(file, gates)]?.max_pixels;
  if (Number.isFinite(max) && max > 0 && typeof createImageBitmap === 'function') {
    let bitmap;
    try { bitmap = await createImageBitmap(file); } catch { throw new Error('This image could not be opened.'); }
    try { if (bitmap.width * bitmap.height > max) throw new Error("This image's dimensions are too large."); }
    finally { bitmap.close(); }
  }
}
export function draftRules(gates, file, actualKind) {
  const kind = actualKind || (file && pickKind(file, gates));
  const caption = Boolean(file && kind && gates.captions.includes(kind));
  const enabled = caption ? canPickFile(file, gates) : gates.text;
  return { caption, enabled, max: caption ? 1024 : gates.maxText, unit: caption ? 'characters' : gates.textUnit };
}
export function draftProblem(rules, value) {
  if (!value.trim()) return '';
  if (!rules.enabled) return 'Text cannot be sent right now. Remove the text to send the file alone.';
  if (Number.isFinite(rules.max) && textSize(value, rules.unit) > rules.max)
    return (rules.caption ? 'Caption' : 'Message') + ' is too long. Maximum: ' + rules.max + ' ' + (rules.unit || 'characters') + '.';
  return '';
}
export function voiceLimit(gates) {
  const max = gates.limits.audio?.max_voice_seconds;
  return mediaKinds(gates).includes('audio') && Number.isFinite(max) && max > 0 ? max : 0;
}
export function staffMediaError(error, gates) {
  const code = error?.code, reason = error?.errors?.[0]?.message;
  if (Number(error?.status) === 413 || code === 'FILE_413') return 'This file is too large.';
  if (code === 'FILE_415') return ({
    invalid_mime: 'This file type cannot be sent.', empty_file: 'This file is empty.',
    image_too_many_pixels: "This image's dimensions are too large.",
    pdf_too_many_pages: 'PDFs can have up to ' + (gates?.limits.document?.max_pages ?? 'the allowed number of') + ' pages.',
    pdf_encrypted: "Password-protected PDFs cannot be sent.", pdf_unreadable: 'This PDF cannot be opened.',
    voice_too_long: 'Voice notes can be up to ' + (gates?.limits.audio?.max_voice_seconds ?? 'the allowed number of') + ' seconds.',
    audio_unreadable: 'This audio cannot be read. Try recording again.',
  })[reason] || 'This file cannot be processed.';
  if (code === 'CONVERSATION_409_NOT_SENDABLE') return ({
    control_ai_active: 'Take over the conversation first.', conversation_closed: 'This conversation is closed.',
    unsupported_message_type: 'This channel cannot send this message type.', caption_not_supported: 'This channel cannot send a caption with this file.',
    text_too_long: 'This message is too long for this channel.', window_closed: 'The 24-hour reply window has closed. Use an approved template if available.',
    invalid_media: 'This file is no longer available. Remove and upload it again.',
  })[reason] || 'This conversation cannot send messages right now.';
  return ({ VALIDATION_422: 'This message is too long or invalid.', CONVERSATION_404: 'The conversation no longer exists.', RATE_LIMIT_429: 'Too many requests. Try again in a minute.', AI_STORAGE_503: 'Could not save the file. Try again.' })[code] || '';
}

// Stable per-message IDs and immutable first-attempt payloads; split text only
// after the file is confirmed. A failed second send never re-sends that file.
export async function sendStaffDraft({ attempt, latest, alive, upload, send, onUploaded, onMessage, onFileSent }) {
  const { file, text } = attempt;
  if (!alive()) return;
  let gates = latest();
  if (file && !attempt.attachment) {
    await checkFile(file, gates);
    if (!alive()) return;
    gates = latest();
    if (!canPickFile(file, gates)) throw new Error('File sending is currently unavailable.');
    attempt.attachment = validateStoredAttachment(await upload(file, pickKind(file, gates), isVoiceFile(file)));
    if (!alive()) return;
    onUploaded(attempt.attachment);
  }
  if (!alive()) return;
  gates = latest();
  const type = attempt.attachment?.kind || 'text';
  const rules = draftRules(gates, file, type);
  const error = draftProblem(rules, text);
  if (error) throw new Error(error);
  if (!canSendMessageType(gates, type)) throw new Error('This message type is currently unavailable.');
  if (!attempt.payload) attempt.payload = file ? {
    client_message_id: attempt.id, message_type: type, attachment_id: attempt.attachment.id,
    ...(rules.caption && text ? { caption: text } : {}),
  } : { client_message_id: attempt.id, message_type: 'text', text };
  const payload = attempt.payload;
  if (payload.caption && !rules.caption) throw new Error('Captions are no longer available. Refresh before retrying.');
  const result = await send(payload);
  if (!alive()) return;
  if (!result?.message?.id) throw new Error('Message confirmation was not returned. Retry the same draft.');
  onMessage(result.message);
  if (file && text && !payload.caption) {
    const next = { file: null, text, id: attempt.textId, attachment: null };
    onFileSent(next);
    if (!alive()) return;
    gates = latest();
    const nextError = draftProblem(draftRules(gates, null), text);
    if (!gates.text || nextError) throw new Error(nextError || 'File sent. Text cannot be sent right now.');
    return sendStaffDraft({ attempt: next, latest, alive, upload, send, onUploaded, onMessage, onFileSent });
  }
}
export function restoredFile(attachment) {
  const stored = validateStoredAttachment(attachment);
  return { name: stored.file_name || 'Attachment', type: stored.mime_type || '', size: stored.size_bytes, restoredAttachment: stored };
}
export function newStaffAttempt(file, text) {
  return { file, text, id: crypto.randomUUID(), textId: crypto.randomUUID(), attachment: file?.restoredAttachment || null };
}