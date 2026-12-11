import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Bot, Check, ChevronDown, ChevronUp, Download, Globe, Headset, Mail, MessageCircle, MoreHorizontal, Paperclip, Phone, RefreshCw, Search, Send, SlidersHorizontal, User, X } from 'lucide-react';
import { useAdminToast } from '../../components/admin/AdminToastProvider';
import { Modal } from '../../components/dashboard/common/DashboardUI';
import { platformConversations as chats } from '../../services/admin/platformCommunication/api';
import './AdminPlatformInboxPage.css';

const EMPTY_FILTERS = { status: '', control_mode: '', assigned: '', unread: '' };
const LABELS = { ai_active: 'AI active', human_active: 'Human active', ai_paused: 'AI paused', awaiting_human: 'Awaiting human', active: 'Open', closed: 'Closed', customer: 'Customer', assistant: 'AI assistant', agent: 'Admin', business_echo: 'Business' };
const label = value => LABELS[value] || String(value || 'Unknown').replaceAll('_', ' ');
const errorText = error => [error?.message, ...(Array.isArray(error?.errors) ? error.errors.map(item => `${item.field || 'Field'}: ${item.message}`) : [])].filter(Boolean).join(' · ') || 'Request failed. Please try again.';
const rows = response => { if (!Array.isArray(response?.items)) throw new Error('Invalid list response.'); return response.items; };
const nameOf = customer => customer?.display_name || 'Visitor';
const initials = name => name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase()).join('') || 'V';
const adminName = user => [user.first_name, user.last_name].filter(Boolean).join(' ') || user.email || 'Admin';
const dateOf = value => { const date = value ? new Date(value) : null; return date && !Number.isNaN(date.getTime()) ? date : null; };
const timeOf = value => dateOf(value)?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) || '';
const dayOf = value => dateOf(value)?.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) || '';
const listTime = value => dayOf(value) === dayOf(Date.now()) ? timeOf(value) : dayOf(value);
const uid = () => crypto.randomUUID();
const mergeMessages = (old, next) => [...new Map([...old, ...next].map(item => [item.id, item])).values()].sort((a, b) => a.seq - b.seq);
const eventKey = event => `${event.type}:${event.at_seq}:${event.at}`;
const mergeEvents = (old, next) => [...new Map([...old, ...next].map(event => [eventKey(event), event])).values()].sort((a, b) => a.at_seq - b.at_seq);
const safeUrl = value => { const url = new URL(value); if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) throw new Error('Unsafe download URL.'); return url.href; };

function Avatar({ name, small = false }) { return <span aria-hidden="true" className={`pib-avatar${small ? ' pib-avatar-small' : ''}`}>{initials(name)}</span>; }
function Status({ mode, status }) { const value = status === 'closed' ? 'closed' : mode; return <span className={`pib-status pib-status-${value || 'unknown'}`}><i />{label(value)}</span>; }
function ErrorLine({ error }) { return error ? <div className="pib-error" role="alert">{error}</div> : null; }
function IconButton({ title, icon: Icon, children, ...props }) { return <button type="button" title={title} aria-label={title} className="pib-icon-button" {...props}><Icon size={18} aria-hidden="true" />{children}</button>; }

function useActions() {
  const toast = useAdminToast();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const run = useCallback(async (fn, success) => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError('');
    try { await fn(); if (success) toast.success(success); return true; }
    catch (failure) { const reason = errorText(failure); setError(reason); toast.error(reason); return false; }
    finally { lock.current = false; setBusy(false); }
  }, [toast]);
  const ask = (question, fn, success) => setConfirmation({ question, fn, success });
  const dialog = confirmation && <Modal title="Confirm action" description={confirmation.question} onClose={() => setConfirmation(null)} footer={<><button type="button" className="pib-modal-cancel" onClick={() => setConfirmation(null)}>Cancel</button><button type="button" className="pib-modal-confirm" onClick={() => { const next = confirmation; setConfirmation(null); run(next.fn, next.success); }}>Confirm</button></>} />;
  return { busy, error, run, ask, dialog };
}

function CustomerPanel({ detail, assignees, onClose }) {
  const customer = detail.customer;
  const assigned = assignees.find(item => item.user_id === detail.assigned_user_id);
  return <aside className="pib-details" aria-label="Customer details">
    <div className="pib-details-heading"><h3>Customer details</h3><IconButton title="Close customer details" icon={X} onClick={onClose} /></div>
    <div className="pib-profile"><Avatar name={nameOf(customer)} /><strong>{nameOf(customer)}</strong><span>Website visitor</span></div>
    <dl className="pib-contact-list">
      <div><User size={17}/><div><dt>Full name</dt><dd>{customer?.display_name || 'Not provided'}</dd></div></div>
      <div><Mail size={17}/><div><dt>Email address</dt><dd>{customer?.email || 'Not provided'}</dd></div></div>
      <div><Phone size={17}/><div><dt>Phone number</dt><dd>{customer?.phone_e164 || 'Not provided'}</dd></div></div>
      <div><Headset size={17}/><div><dt>Assigned to</dt><dd>{assigned ? adminName(assigned) : detail.assigned_user_id ? 'Assigned admin' : 'Unassigned'}</dd></div></div>
      <div><Globe size={17}/><div><dt>Channel</dt><dd>Website chat</dd></div></div>
    </dl>
    {detail.handover_context && <div className="pib-context"><h4>Handover context</h4><p>{typeof detail.handover_context === 'string' ? detail.handover_context : JSON.stringify(detail.handover_context, null, 2)}</p></div>}
  </aside>;
}

function MessageBubble({ item, human, busy, onDownload, onResend }) {
  const outbound = item.direction === 'outbound';
  const attachments = Array.isArray(item.attachments) ? item.attachments.filter(file => file?.id) : [];
  const files = [...attachments];
  if (item.attachment_id && !files.some(file => file.id === item.attachment_id)) files.push({ id: item.attachment_id });
  if (item.is_notice) return <div className="pib-event">{item.text}</div>;
  return <div className={`pib-message-row ${outbound ? 'pib-outbound' : 'pib-inbound'}`}>
    {!outbound && <span className="pib-message-avatar"><User size={15}/></span>}
    <article className={`pib-bubble${item.role === 'assistant' ? ' pib-ai-bubble' : ''}`}>
      <div className="pib-bubble-author">{item.role === 'assistant' && <Bot size={14}/>} {label(item.role)}</div>
      {item.text && <div className="pib-message-text">{item.text}</div>}
      {item.message_type && item.message_type !== 'text' && !files.length && <span className="pib-media-note">{label(item.message_type)} · Attachment details unavailable</span>}
      {files.map(file => <button type="button" className="pib-attachment" key={file.id} disabled={busy} onClick={() => onDownload(file.id)}><Download size={15}/>{file.file_name || 'Download attachment'}</button>)}
      <div className="pib-bubble-meta"><time dateTime={item.created_at}>{timeOf(item.created_at)}</time>{outbound && item.delivery_state && <span className={['failed', 'unknown'].includes(item.delivery_state) ? 'pib-failed' : ''}>{['sent', 'delivered', 'read'].includes(item.delivery_state) && <Check size={12}/>} {label(item.delivery_state)}</span>}</div>
      {human && item.role === 'agent' && outbound && ['failed', 'unknown'].includes(item.delivery_state) && <button type="button" className="pib-resend" disabled={busy} onClick={() => onResend(item.id)}>Retry message</button>}
    </article>
  </div>;
}

function Thread({ id, assignees, onChanged, onDeleted, onBack }) {
  const a = useActions();
  const [detail, setDetail] = useState(null);
  const [messages, setMessages] = useState([]);
  const [events, setEvents] = useState([]);
  const [more, setMore] = useState(false);
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [pollError, setPollError] = useState('');
  const [loading, setLoading] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [olderLoading, setOlderLoading] = useState(false);
  const current = useRef({ messages: [], detail: null, eventCursor: 0 });
  const attempt = useRef(null);
  const typing = useRef({ timer: null, last: 0 });
  const operation = useRef(false);
  const mounted = useRef(false);
  const version = useRef(0);
  const readSeq = useRef(0);
  const resend = useRef(new Map());
  const scrollRef = useRef(null);
  const fileRef = useRef(null);
  const scrollPlan = useRef({ bottom: true, prepend: null });

  const updatePage = useCallback((page, history = false, prepend = false) => {
    if (!mounted.current) return;
    const incoming = rows(page);
    const node = scrollRef.current;
    if (node && prepend) scrollPlan.current.prepend = { height: node.scrollHeight, top: node.scrollTop };
    if (node && !prepend) scrollPlan.current.bottom = node.scrollHeight - node.clientHeight - node.scrollTop < 100;
    const previous = current.current.messages;
    const merged = mergeMessages(previous, incoming);
    current.current.messages = merged;
    setMessages(merged);
    setEvents(old => mergeEvents(old, page.handover_events || []));
    current.current.eventCursor = Math.max(current.current.eventCursor, page.event_cursor || 0);
    if (history) setMore(page.has_more === true);
  }, []);

  useLayoutEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const plan = scrollPlan.current;
    if (plan.prepend) { node.scrollTop = plan.prepend.top + node.scrollHeight - plan.prepend.height; plan.prepend = null; }
    else if (plan.bottom) node.scrollTop = node.scrollHeight;
  }, [messages, events, loading]);

  const refresh = useCallback(async signal => {
    const requestVersion = ++version.current;
    const valid = () => mounted.current && !signal?.aborted && requestVersion === version.current;
    const response = await chats.get(id, signal);
    const next = response?.conversation || response;
    if (next?.channel !== 'webchat') throw new Error('This inbox only supports website conversations.');
    if (!valid()) return;
    current.current.detail = next;
    setDetail(next);
    const last = current.current.messages.at(-1)?.seq;
    const page = await chats.messages(id, { ...(last != null ? { after_seq: last } : {}), limit: 50 }, signal);
    if (!valid()) return;
    updatePage(page, last == null);
    if (last != null && current.current.messages.some(item => item.direction === 'outbound' && ['queued', 'sending', 'sent', 'delivered'].includes(item.delivery_state))) {
      const recent = await chats.messages(id, { limit: 50 }, signal);
      if (!valid()) return;
      updatePage(recent);
    }
    const through = current.current.messages.at(-1)?.seq;
    if (through != null && through > readSeq.current && next.unread_count > 0 && !document.hidden) {
      await chats.read(id, through);
      if (valid()) readSeq.current = through;
    }
    if (valid()) setPollError('');
  }, [id, updatePage]);

  useEffect(() => {
    mounted.current = true;
    const typingState = typing.current;
    const controller = new AbortController();
    let active = true;
    let timer;
    let delay = 4000;
    const tick = async () => {
      try { if (!document.hidden && !operation.current) await refresh(controller.signal); delay = 4000; }
      catch (failure) { if (active && !controller.signal.aborted) { setPollError(errorText(failure)); delay = Math.min(delay * 2, 30000); } }
      finally { if (active) { setLoading(false); timer = setTimeout(tick, delay); } }
    };
    tick();
    return () => { active = false; mounted.current = false; controller.abort(); clearTimeout(timer); clearTimeout(typingState.timer); if (typingState.last) chats.typing(id, false).catch(() => {}); };
  }, [id, refresh]);

  const active = detail?.status === 'active';
  const human = active && detail.control_mode === 'human_active';
  const canAccept = active && detail.control_mode === 'awaiting_human';
  const canTakeover = active && (['awaiting_human', 'ai_paused'].includes(detail.control_mode) || (detail.control_mode === 'ai_active' && Boolean(detail.handover_requested_at)));
  const stopTyping = useCallback(() => { clearTimeout(typing.current.timer); if (typing.current.last) { typing.current.last = 0; chats.typing(id, false).catch(() => {}); } }, [id]);
  useEffect(() => { if (!human) stopTyping(); }, [human, stopTyping]);

  const action = async fn => {
    operation.current = true;
    version.current += 1;
    try {
      await fn();
      if (mounted.current) {
        try { await refresh(); } catch (failure) { setPollError(errorText(failure)); }
        onChanged();
      }
    } catch (failure) {
      if (failure.status === 409 && mounted.current) { try { await refresh(); } catch (refreshError) { setPollError(errorText(refreshError)); } }
      throw failure;
    } finally { operation.current = false; }
  };
  const change = (fn, success) => a.run(() => action(fn), success);
  const confirm = (question, fn, success) => { setMenuOpen(false); a.ask(question, () => action(fn), success); };
  const manualRefresh = () => a.run(async () => { await refresh(); onChanged(); }, 'Conversation refreshed.');
  const handleText = value => {
    setText(value);
    if (!human) return;
    clearTimeout(typing.current.timer);
    if (value.trim() && Date.now() - typing.current.last > 2500) { typing.current.last = Date.now(); chats.typing(id, true).catch(() => {}); }
    if (!value.trim()) stopTyping(); else typing.current.timer = setTimeout(stopTyping, 3500);
  };
  const send = async event => {
    event.preventDefault();
    if (!human || (!text.trim() && !file)) return;
    stopTyping();
    await change(async () => {
      let saved = attempt.current;
      if (!saved || saved.text !== text || saved.file !== file) { saved = { text, file, client_message_id: uid(), attachment: null }; attempt.current = saved; }
      if (file && !saved.attachment) {
        const kind = file.type.startsWith('image/') ? 'image' : file.type.startsWith('audio/') ? 'audio' : file.type.startsWith('video/') ? 'video' : 'document';
        saved.attachment = await chats.upload(id, file, kind);
      }
      const payload = saved.attachment ? { client_message_id: saved.client_message_id, message_type: saved.attachment.kind, attachment_id: saved.attachment.id, caption: text.trim() || null } : { client_message_id: saved.client_message_id, message_type: 'text', text: text.trim() };
      const result = await chats.send(id, payload);
      if (!result?.message?.id) throw new Error('Message confirmation was not returned. Retry using the same draft.');
      updatePage({ items: [result.message] });
      scrollPlan.current.bottom = true;
      attempt.current = null;
      setText(''); setFile(null);
    }, 'Message accepted for delivery.');
  };
  const download = attachment => a.run(async () => {
    const popup = window.open('about:blank', '_blank');
    if (popup) popup.opener = null;
    try { const response = await chats.download(id, attachment); const url = safeUrl(response.url); if (popup) popup.location.replace(url); else window.location.assign(url); }
    catch (failure) { popup?.close(); throw failure; }
  });
  const retryMessage = messageId => change(async () => {
    const key = resend.current.get(messageId) || uid();
    resend.current.set(messageId, key);
    await chats.resend(id, messageId, key);
    resend.current.delete(messageId);
  }, 'Retry accepted.');
  const loadOlder = () => a.run(async () => {
    if (current.current.messages[0]?.seq == null) return;
    operation.current = true; version.current += 1; setOlderLoading(true);
    try { const page = await chats.messages(id, { before_seq: current.current.messages[0].seq, limit: 50 }); updatePage(page, true, true); }
    finally { operation.current = false; setOlderLoading(false); }
  });
  const exportPdf = () => { setMenuOpen(false); a.run(async () => {
    const blob = await chats.exportPdf(id);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = `conversation-${id}.pdf`; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'PDF download started.'); };

  return <section className="pib-thread" aria-label="Conversation">
    <header className="pib-thread-header">
      <div className="pib-thread-top"><IconButton title="Back to conversations" icon={ArrowLeft} onClick={onBack}/>{detail && <Avatar name={nameOf(detail.customer)}/>}<div className="pib-thread-title"><h2>{detail ? nameOf(detail.customer) : 'Conversation'}</h2><span><Globe size={13}/> Website chat</span></div>{detail && <div className="pib-header-actions"><IconButton title="Customer details" icon={User} aria-expanded={detailsOpen} onClick={() => { setDetailsOpen(value => !value); setMenuOpen(false); }}/><IconButton title="Refresh conversation" icon={RefreshCw} disabled={a.busy} onClick={manualRefresh}/><div className="pib-menu-anchor"><IconButton title="Conversation actions" icon={MoreHorizontal} aria-expanded={menuOpen} onClick={() => setMenuOpen(value => !value)}/>{menuOpen && <div className="pib-menu"><button type="button" disabled={a.busy} onClick={exportPdf}><Download size={16}/> Export PDF</button><button type="button" disabled={a.busy} onClick={() => confirm(active ? 'Close this conversation?' : 'Reopen this conversation?', () => active ? chats.close(id) : chats.reopen(id), active ? 'Conversation closed.' : 'Conversation reopened.')}>{active ? 'Close conversation' : 'Reopen conversation'}</button>{detail.status === 'closed' && <button type="button" className="pib-danger" disabled={a.busy} onClick={() => { setMenuOpen(false); a.ask('Permanently delete this closed conversation?', async () => { await chats.remove(id); onDeleted(); }, 'Conversation deleted.'); }}>Delete conversation</button>}</div>}</div></div>}</div>
      {detail && <div className="pib-control-bar"><Status mode={detail.control_mode} status={detail.status}/><div className="pib-control-actions">{active && <select aria-label="Assign conversation" value={detail.assigned_user_id || ''} disabled={a.busy} onChange={event => { const value = event.target.value || null; confirm('Change assigned superadmin?', () => chats.assign(id, value), 'Assignment updated.'); }}><option value="">Unassigned</option>{detail.assigned_user_id && !assignees.some(user => user.user_id === detail.assigned_user_id && user.assignable !== false) && <option value={detail.assigned_user_id} disabled>Assigned admin</option>}{assignees.filter(user => user.assignable !== false).map(user => <option key={user.user_id} value={user.user_id}>{adminName(user)}</option>)}</select>}{canAccept && <button type="button" className="pib-primary" disabled={a.busy} onClick={() => confirm('Accept human support request?', () => chats.control(id, 'accept', detail.control_version), 'Handover accepted.')}>Accept handover</button>}{canTakeover && <button type="button" className={canAccept ? 'pib-secondary' : 'pib-primary'} disabled={a.busy} onClick={() => confirm('Take control of this conversation?', () => chats.control(id, 'takeover', detail.control_version), 'Conversation taken over.')}>Take over</button>}{human && <button type="button" className="pib-primary" disabled={a.busy} onClick={() => confirm('Return this conversation to AI?', () => chats.control(id, 'return-to-ai', detail.control_version), 'Returned to AI.')}>Return to AI</button>}</div></div>}
    </header>
    <div className="pib-thread-body"><div className="pib-chat-column"><ErrorLine error={pollError || a.error}/><div className="pib-message-scroll" ref={scrollRef} role="log" aria-label="Messages">{loading && <p className="pib-empty-text">Loading conversation…</p>}{!loading && !detail && <button type="button" className="pib-secondary" disabled={a.busy} onClick={manualRefresh}>Retry conversation</button>}{more && <div className="pib-older"><button type="button" className="pib-secondary" disabled={a.busy || olderLoading} onClick={loadOlder}><ChevronUp size={15}/>{olderLoading ? 'Loading…' : 'Load older messages'}</button></div>}{!loading && detail && !messages.length && <p className="pib-empty-text">No messages yet.</p>}{messages.map((item, index) => <div key={item.id} className="pib-message-group">{dayOf(item.created_at) && (index === 0 || dayOf(item.created_at) !== dayOf(messages[index - 1].created_at)) && <div className="pib-day">{dayOf(item.created_at)}</div>}{events.filter(event => event.at_seq <= item.seq && (index === 0 || event.at_seq > messages[index - 1].seq)).map(event => <div className="pib-event" key={eventKey(event)}>{label(event.type)}{event.actor_name ? ` · ${event.actor_name}` : ''}</div>)}<MessageBubble item={item} human={human} busy={a.busy} onDownload={download} onResend={retryMessage}/></div>)}{events.filter(event => event.at_seq > (messages.at(-1)?.seq || 0)).map(event => <div key={eventKey(event)} className="pib-event">{label(event.type)}</div>)}</div>
    {detail && <footer className="pib-composer">{!human && <div className="pib-composer-notice"><Bot size={17}/><span>{detail.status === 'closed' ? 'This conversation is closed. Reopen it to continue.' : canAccept ? 'A visitor is waiting for human support. Accept handover to reply.' : detail.control_mode === 'ai_paused' ? 'AI is paused. Take over to send a reply.' : 'AI is handling this conversation. Manual replies require human control.'}</span></div>}<form onSubmit={send}>{file && human && <div className="pib-file"><Paperclip size={15}/><span>{file.name}</span><IconButton title="Remove attachment" icon={X} disabled={a.busy} onClick={() => setFile(null)}/></div>}<div className="pib-compose-row"><input type="file" ref={fileRef} hidden disabled={!human || a.busy} onChange={event => { setFile(event.target.files?.[0] || null); event.target.value = ''; }}/><IconButton title="Attach media" icon={Paperclip} disabled={!human || a.busy} onClick={() => fileRef.current?.click()}/><textarea rows={2} aria-label="Reply" placeholder={human ? 'Type a reply…' : 'Manual replies unavailable'} maxLength={4096} value={text} disabled={!human || a.busy} onChange={event => handleText(event.target.value)}/><button type="submit" aria-label="Send reply" className="pib-primary pib-send" disabled={!human || a.busy || (!text.trim() && !file)}><Send size={17}/><span>Send</span></button></div></form></footer>}</div>{detailsOpen && detail && <CustomerPanel detail={detail} assignees={assignees} onClose={() => setDetailsOpen(false)}/>}</div>{a.dialog}
  </section>;
}

export function AdminPlatformInboxPage() {
  const toast = useAdminToast();
  const [params, setParams] = useSearchParams();
  const selected = params.get('conversation_id') || '';
  const endpoint = params.get('endpoint_id') || '';
  const [assignees, setAssignees] = useState([]);
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [error, setError] = useState('');
  const [assigneeError, setAssigneeError] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [pageDepth, setPageDepth] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const eventCursor = useRef(0);
  const filterKey = JSON.stringify([filters, query, endpoint]);
  const request = useRef({ filterKey: '', depth: 1 });
  const activeFilters = Object.values(filters).filter(Boolean).length;

  useEffect(() => { const timer = setTimeout(() => setQuery(search.trim()), 300); return () => clearTimeout(timer); }, [search]);
  useEffect(() => { let live = true; chats.assignees().then(response => { if (live) { setAssignees(rows(response)); setAssigneeError(''); } }).catch(failure => { if (live) { const reason = errorText(failure); setAssigneeError(reason); toast.error(reason); } }); return () => { live = false; }; }, [toast, refresh]);
  useEffect(() => {
    const [currentFilters, currentQuery, currentEndpoint] = JSON.parse(filterKey);
    if (request.current.filterKey !== filterKey) { request.current = { filterKey, depth: 1 }; setItems([]); setCursor(null); setPageDepth(1); setLoading(true); }
    const depth = request.current.filterKey === filterKey ? Math.min(pageDepth, request.current.depth) : 1;
    const controller = new AbortController();
    let live = true;
    let timer;
    let delay = 4000;
    const poll = async () => {
      try {
        if (!document.hidden) {
          let next = null; const all = [];
          for (let index = 0; index < depth; index += 1) {
            const data = await chats.list({ ...currentFilters, channel: 'webchat', endpoint_id: currentEndpoint, search: currentQuery, limit: 25, cursor: next }, controller.signal);
            if (!live) return;
            all.push(...rows(data)); next = data.next_cursor; eventCursor.current = Math.max(eventCursor.current, data.event_cursor || 0);
            if (!next) break;
          }
          if (live) { setItems([...new Map(all.map(item => [item.id, item])).values()]); setCursor(next); setError(''); }
        }
        delay = 4000;
      } catch (failure) { if (live && !controller.signal.aborted) { setError(errorText(failure)); delay = Math.min(delay * 2, 30000); } }
      finally { if (live) { setLoading(false); setLoadingMore(false); timer = setTimeout(poll, delay); } }
    };
    poll();
    return () => { live = false; controller.abort(); clearTimeout(timer); };
  }, [filterKey, pageDepth, refresh]);
  const select = id => setParams(old => { const next = new URLSearchParams(old); if (id) next.set('conversation_id', id); else next.delete('conversation_id'); return next; });
  const refreshList = () => setRefresh(value => value + 1);
  const changeFilter = (key, value) => setFilters(old => ({ ...old, [key]: value }));
  const loadMore = () => { if (!cursor || loadingMore) return; setLoadingMore(true); request.current.depth = pageDepth + 1; setPageDepth(value => value + 1); };

  return <main className="pib-page"><header className="pib-page-heading"><div><span className="pib-eyebrow"><Globe size={15}/> PLATFORM · WEBSITE CHAT</span><h1>Support Inbox</h1><p>Manage official website conversations and human support.</p></div><button type="button" aria-label="Refresh inbox" className="pib-secondary" onClick={refreshList}><RefreshCw size={17}/> Refresh inbox</button></header><div className={`pib-workspace${selected ? ' pib-has-selection' : ''}`}><aside className="pib-list" aria-label="Conversations"><div className="pib-list-heading"><h2>Conversations</h2><IconButton title="Filters" icon={SlidersHorizontal} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(value => !value)}>{activeFilters > 0 && <span className="pib-filter-count">{activeFilters}</span>}</IconButton></div><div className="pib-list-controls"><div className="pib-search"><Search size={18}/><input aria-label="Search conversations" value={search} maxLength={100} placeholder="Search conversations" onChange={event => setSearch(event.target.value)}/>{search && <IconButton title="Clear search" icon={X} onClick={() => setSearch('')}/>}</div><div className="pib-tabs" aria-label="Unread filter"><button type="button" aria-pressed={filters.unread === ''} onClick={() => changeFilter('unread', '')}>All chats</button><button type="button" aria-pressed={filters.unread === 'true'} onClick={() => changeFilter('unread', 'true')}>Unread</button><button type="button" className="pib-filter-toggle" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(value => !value)}>Filters <ChevronDown size={14}/></button></div>{filtersOpen && <div className="pib-filter-panel"><label>Status<select value={filters.status} onChange={event => changeFilter('status', event.target.value)}><option value="">All statuses</option>{['active', 'closed'].map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label><label>Control mode<select value={filters.control_mode} onChange={event => changeFilter('control_mode', event.target.value)}><option value="">All modes</option>{['ai_active', 'human_active', 'ai_paused', 'awaiting_human'].map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label><label>Assigned to<select value={filters.assigned} onChange={event => changeFilter('assigned', event.target.value)}><option value="">All admins</option><option value="me">Me</option><option value="none">Unassigned</option>{assignees.filter(user => user.assignable !== false).map(user => <option key={user.user_id} value={user.user_id}>{adminName(user)}</option>)}</select></label><label>Read status<select value={filters.unread} onChange={event => changeFilter('unread', event.target.value)}><option value="">All</option><option value="true">Unread</option><option value="false">Read</option></select></label><button type="button" className="pib-secondary" onClick={() => setFilters(EMPTY_FILTERS)}>Reset filters</button></div>}{endpoint && <span className="pib-endpoint-filter">Widget endpoint filter active</span>}<ErrorLine error={error || assigneeError}/></div><div className="pib-list-scroll">{loading && <p className="pib-empty-text">Loading inbox…</p>}{!loading && !items.length && !error && <div className="pib-empty-list"><MessageCircle size={30}/><strong>No conversations found</strong><span>Try a different search or filter.</span></div>}{items.map(item => <button key={item.id} type="button" className={`pib-list-item${selected === item.id ? ' pib-selected' : ''}`} aria-current={selected === item.id ? 'true' : undefined} onClick={() => select(item.id)}><Avatar small name={nameOf(item.customer)}/><div className="pib-list-copy"><div className="pib-list-name"><strong>{nameOf(item.customer)}</strong><time dateTime={item.last_message_at || undefined}>{listTime(item.last_message_at)}</time></div><div className="pib-list-sub"><span>{item.customer?.phone_masked || 'Website visitor'}</span>{item.unread_count > 0 && <b className="pib-unread">{item.unread_count}</b>}</div><Status mode={item.control_mode} status={item.status}/></div></button>)}{cursor && <div className="pib-list-more"><button type="button" className="pib-secondary" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading…' : 'Load more conversations'}</button></div>}</div></aside>{selected ? <Thread key={selected} id={selected} assignees={assignees} onChanged={refreshList} onDeleted={() => { select(''); refreshList(); }} onBack={() => select('')}/> : <section className="pib-no-thread"><span><MessageCircle size={38}/></span><h2>Select a conversation</h2><p>Open a website conversation to view messages and customer details.</p></section>}</div></main>;
}
