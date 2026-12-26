// Shared presentation and read-receipt rules from INBOX_LIST_AND_READ_RECEIPTS_FRONTEND_HANDOVER.md.
export function inboxPreview(row, userId) {
  const item = row?.last_message;
  if (item == null) return {
    text: item === null ? 'No messages yet' : 'No message preview',
    createdAt: null,
  };
  const cues = {
    customer: 'Customer',
    assistant: 'AI',
    agent: item.sender_user_id && item.sender_user_id === userId ? 'You' : 'Staff',
    campaign: 'Campaign',
    business_echo: 'Business',
  };
  const sender = cues[item.role] || (item.direction === 'inbound' ? 'Customer' : item.direction === 'outbound' ? 'Business' : '');
  const preview = typeof item.preview === 'string' ? item.preview : '';
  return {
    text: preview ? (sender ? sender + ': ' + preview : preview) : 'No message preview',
    createdAt: item.created_at || null,
  };
}

export function inboxPreviewTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

// Initial history is acknowledged once. Subsequent acknowledgements are
// triggered by a newly loaded inbound message, not outbound or delivery edits.
export function readTarget(messages, progress) {
  let throughSeq = 0;
  let inboundSeq = 0;
  for (const message of messages || []) {
    if (!Number.isSafeInteger(message.seq) || message.seq <= 0) continue;
    throughSeq = Math.max(throughSeq, message.seq);
    if (message.direction === 'inbound') inboundSeq = Math.max(inboundSeq, message.seq);
  }
  if (!throughSeq || (progress.opened && (inboundSeq <= progress.inboundSeq || throughSeq <= progress.throughSeq))) return null;
  return { throughSeq, inboundSeq };
}
