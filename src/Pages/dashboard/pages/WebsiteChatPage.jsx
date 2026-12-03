import './WebsiteChatPage.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Copy, MessageCircle, RefreshCw, Save, Trash2, Upload } from 'lucide-react';
import { websiteChatApi as api } from '../../../services/dashboard/website-chat.api';
import { getCurrentWorkspace } from '../../../services/apiClient';
import { Modal, useNotice } from '../../../components/dashboard/common/DashboardUI';

const defaults = { name: '', domains: '', enabled: true, ai_enabled: true, greeting: 'Hi! How can we help you today?', expected_reply_time: '', brand_color: '#173F32', quick_replies: [] };
const fromWidget = w => ({ ...defaults, name: w.name, domains: w.domains.map(d => d.hostname).join(', '), enabled: w.enabled, ai_enabled: w.ai_enabled, ...w.settings, expected_reply_time: w.settings.expected_reply_time || '' });
const domainsOf = value => [...new Set(value.split(',').map(x => x.trim()).filter(Boolean))];
const installText = { not_installed: 'Not detected yet. Paste the code on your website.', detected: 'Widget detected on your site.', verified: 'Working: messages received.', disabled: 'Switched off.', error: 'A website outside your allowed domains tried to load this widget.' };
const guides = {
  WordPress: 'Use a footer code plugin and paste the snippet in the footer.',
  Shopify: 'Open the theme layout (theme.liquid) and paste before the closing body tag.',
  Wix: 'Open Settings → Custom Code and add the snippet at Body - end.',
  Squarespace: 'Open Code Injection and paste the snippet in Footer.',
  'Custom / Developer': 'Paste the snippet before the closing body tag in your shared HTML layout.',
};
const messageOf = e => e?.message || 'Request failed.';

export default function WebsiteChatPage() {
  const navigate = useNavigate();
  const { Notice, showNotice } = useNotice();
  const [list, setList] = useState({ items: [], widget_limit: 0, widgets_used: 0 });
  const [widget, setWidget] = useState(null);
  const [form, setForm] = useState(defaults);
  const [role, setRole] = useState('');
  const [embed, setEmbed] = useState(null);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [confirmError, setConfirmError] = useState('');
  const [reply, setReply] = useState('');
  const [platform, setPlatform] = useState('WordPress');
  const [domain, setDomain] = useState('');
  const [creating, setCreating] = useState(false);
  const lock = useRef(false);
  const fileRef = useRef(null);
  const canManage = ['owner', 'admin'].includes(role);
  const disabled = busy || loading || !canManage;
  const change = (key, value) => setForm(f => ({ ...f, [key]: value }));
  const fieldError = name => fieldErrors.filter(e => String(e.field || '').split('.').includes(name)).map(e => e.message).join(' · ');
  const apply = useCallback(w => { setWidget(w); setForm(w ? fromWidget(w) : defaults); setEmbed(null); }, []);
  const read = useCallback(async (id) => {
    const result = await api.list(); setList(result);
    const item = result.items.find(w => w.id === id) || result.items[0];
    if (!item) { apply(null); return; }
    const fresh = await api.get(item.id); apply(fresh);
    setEmbed(await api.embed(fresh.id));
  }, [apply]);
  const load = useCallback(async (id) => {
    setLoading(true); setError('');
    try {
      const ws = await getCurrentWorkspace();
      setRole(String(ws.my_role || ws.workspace?.my_role || ws.role || ws.workspace?.role || '').toLowerCase());
      await read(id);
    } catch (e) { setError(messageOf(e)); }
    finally { setLoading(false); }
  }, [read]);
  useEffect(() => { load(); }, [load]);
  const run = async (fn, success) => {
    if (lock.current || !canManage) return;
    lock.current = true; setBusy(true); setError(''); setFieldErrors([]); setConfirmError('');
    try {
      const result = await fn();
      if (result?.status === 'disconnected') { setCreating(false); setWidget(null); setEmbed(null); }
      else if (result?.id) { apply(result); setCreating(false); }
      setConfirm(null); showNotice(success, 'success');
      try { await read(result?.status === 'disconnected' ? undefined : result?.id || widget?.id); }
      catch (e) { setError(`Saved, but refresh failed: ${messageOf(e)}`); }
    } catch (e) {
      setError(messageOf(e)); setConfirmError(messageOf(e)); setFieldErrors(Array.isArray(e.errors) ? e.errors : []); showNotice(messageOf(e), 'error');
      if (e.code === 'CHANNEL_409_VERSION' || e.code === 'CHANNEL_404') {
        setConfirm(null);
        try { await read(widget?.id); setError('Widget changed on the server. Review the latest settings and retry.'); } catch (refreshError) { setError(messageOf(refreshError)); }
      }
    } finally { lock.current = false; setBusy(false); }
  };
  const save = e => {
    e.preventDefault();
    const domains = domainsOf(form.domains);
    const settings = { greeting: form.greeting.trim(), expected_reply_time: form.expected_reply_time.trim() || null, brand_color: form.brand_color, quick_replies: form.quick_replies };
    if (!form.name.trim() || !settings.greeting || domains.length > 20 || settings.quick_replies.length > 5 || (!creating && widget && form.enabled && !domains.length)) { setError('Enter a name and greeting, use at most 20 domains and 5 quick replies, and add a domain before enabling.'); return; }
    const body = { name: form.name.trim(), domains, enabled: Boolean(form.enabled && domains.length), ai_enabled: form.ai_enabled, settings };
    if (!widget || creating) { run(() => api.create(body), 'Widget created.'); return; }
    const old = fromWidget(widget);
    const patch = { expected_version: widget.settings_version };
    ['name', 'enabled', 'ai_enabled'].forEach(k => { if (body[k] !== old[k]) patch[k] = body[k]; });
    if (JSON.stringify(domains) !== JSON.stringify(domainsOf(old.domains))) patch.domains = domains;
    const changed = Object.fromEntries(Object.entries(settings).filter(([k,v]) => JSON.stringify(v) !== JSON.stringify(widget.settings[k])));
    if (Object.keys(changed).length) patch.settings = changed;
    const removed = widget.domains.some(d => !domains.includes(d.hostname));
    if ((removed && patch.domains) || widget.settings.quick_replies.some(r => !settings.quick_replies.includes(r))) setConfirm({ title: 'Confirm settings removal?', text: 'Removed domains or quick replies will no longer be available.', action: () => run(() => api.update(widget.id, patch), 'Settings saved.') });
    else run(() => api.update(widget.id, patch), 'Settings saved.');
  };
  const ask = (title, text, fn, success) => { setConfirmError(''); setConfirm({ title, text, action: () => run(fn, success) }); };
  const upload = e => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file || !widget) return;
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || !file.size || file.size > 4 * 1024 * 1024) { setError('Choose a PNG, JPEG or WebP image up to 4 MB.'); return; }
    run(() => api.uploadIcon(widget.id, file), 'Icon uploaded.');
  };
  const copy = async () => { try { await navigator.clipboard.writeText(embed.snippet); showNotice('Embed code copied.', 'success'); } catch { setError('Copy the snippet manually.'); } };
  const addReply = () => { const text = reply.trim(); if (text && text.length <= 40 && form.quick_replies.length < 5 && !form.quick_replies.includes(text)) change('quick_replies', [...form.quick_replies, text]); setReply(''); };
  const hasForm = widget || (canManage && list.widgets_used < list.widget_limit);
  const active = widget && !creating;
  const invalid = name => fieldError(name) ? <small role="alert">{fieldError(name)}</small> : null;

  return <div className="wc-page">
    {Notice}
    <button className="wc-back" onClick={() => navigate('/dashboard/channels')}><ArrowLeft size={16}/> Back to channels</button>
    <header className="wc-page-header"><div><h1>Website Chat</h1><p>Manage and embed your AI assistant on your website.</p></div><button className="wc-outline-button" disabled={busy || loading} onClick={() => { setCreating(false); load(widget?.id); }}><RefreshCw size={15}/> Refresh</button></header>
    {error && <div className="wc-error" role="alert">{error}{fieldErrors.map((e,i) => <div key={i}>{e.field}: {e.message}</div>)}</div>}
    {loading ? <div className="wc-loading">Loading website widgets…</div> : <>
      <section className="wc-panel"><h2>Website widgets · {list.widgets_used}/{list.widget_limit}</h2>
        {list.items.length > 0 && <select aria-label="Select widget" disabled={busy} value={creating ? '' : widget?.id || ''} onChange={e => { if (e.target.value) { setCreating(false); load(e.target.value); } }}><option value="" disabled>Select widget</option>{list.items.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select>}
        {canManage && list.widgets_used < list.widget_limit && !creating && widget && <button className="wc-outline-button" disabled={busy} onClick={() => { setCreating(true); setForm(defaults); setEmbed(null); }}>Create another widget</button>}
        {!canManage && <p className="wc-help-text">Read-only access. Only workspace owners and admins can manage widgets.</p>}
      </section>
      {!hasForm ? <p className="wc-help-text">No widget available. Contact your workspace owner or backend team.</p> : <div className="wc-layout">
        <div className="wc-left-column">
          <section className="wc-panel wc-enable-panel"><div className="wc-enable-copy"><h2>Enable widget</h2><p>Save settings to apply changes.</p></div><label className="wc-enable-control"><input type="checkbox" checked={Boolean(form.enabled && domainsOf(form.domains).length)} disabled={disabled || !domainsOf(form.domains).length} onChange={e => change('enabled', e.target.checked)}/><span className={`wc-state ${form.enabled && domainsOf(form.domains).length ? 'on' : ''}`}>{form.enabled && domainsOf(form.domains).length ? 'On' : 'Off'}</span></label></section>
          {active && <>
            <section className="wc-panel"><h2>Chat bubble icon</h2><div className="wc-icon-upload-row"><div className="wc-icon-preview">{widget.icon_url ? <img src={widget.icon_url} alt="Widget icon"/> : <MessageCircle/>}</div><input className="wc-hidden-file" ref={fileRef} type="file" accept=".png,.jpg,.jpeg,.webp" onChange={upload}/><button className="wc-outline-button" disabled={disabled} onClick={() => fileRef.current.click()}><Upload size={15}/> Upload icon</button>{widget.icon_url && <button className="wc-danger-button" disabled={disabled} onClick={() => ask('Remove icon?', 'The default icon will be restored.', () => api.removeIcon(widget.id), 'Icon removed.')}><Trash2 size={15}/> Remove</button>}</div><p className="wc-file-hint">PNG, JPEG or WebP · Maximum 4 MB</p></section>
            <section className="wc-panel"><h2>Installation status</h2><p className="wc-help-text">{installText[widget.install?.state] || 'Status unavailable'}</p>{widget.install?.last_seen_at && <p className="wc-help-text">Last seen: {new Date(widget.install.last_seen_at).toLocaleString()}</p>}{widget.install?.state === 'error' && widget.install.last_refused_origin && <><p>{widget.install.last_refused_origin}</p><button className="wc-outline-button" disabled={disabled} onClick={() => run(() => api.addDomain(widget.id, widget.install.last_refused_origin), 'Domain added.')}>Add this domain</button></>}<p className="wc-help-text">Paste the snippet before the closing body tag on every page.</p><div className="wc-snippet-row"><code className="wc-snippet-code">{embed?.snippet || 'Embed code unavailable'}</code><button className="wc-outline-button" disabled={!embed?.snippet || busy} onClick={copy}><Copy size={15}/> Copy</button></div>{embed?.csp_hint && <details><summary>CSP instructions</summary><code style={{ overflowWrap: 'anywhere' }}>{embed.csp_hint}</code></details>}<div className="wc-key-footer"><span>Public key: <strong>{widget.public_key}</strong></span><button className="wc-danger-link" disabled={disabled} onClick={() => ask('Rotate public key?', 'The old snippet stops working immediately. Replace it on every website.', () => api.rotate(widget.id), 'Public key rotated.')}>Rotate key</button></div></section>
            <section className="wc-panel wc-install-panel"><h2>Installation guide</h2><div className="wc-platform-tabs">{Object.keys(guides).map(p => <button key={p} className={p === platform ? 'active' : ''} onClick={() => setPlatform(p)}>{p}</button>)}</div><p className="wc-help-text">{guides[platform]}</p><button className="wc-outline-button" onClick={() => navigate('/dashboard/support')}>Contact support</button></section>
            <section className="wc-panel"><h2>Allowed domains</h2>{widget.domains.map(d => <div className="wc-quick-reply-row" key={d.id}><span>{d.hostname}</span>{canManage && <button disabled={busy || (widget.enabled && widget.domains.length === 1)} aria-label={`Remove ${d.hostname}`} onClick={() => ask('Remove domain?', `${d.hostname} will no longer be allowed.`, () => api.removeDomain(widget.id, d.id), 'Domain removed.')}><Trash2 size={14}/></button>}</div>)}{canManage && <div className="wc-add-reply"><input aria-label="New domain" value={domain} onChange={e => setDomain(e.target.value)} placeholder="example.com"/><button disabled={busy || !domain.trim() || widget.domains.length >= 20} onClick={() => run(async () => { const result = await api.addDomain(widget.id, domain.trim()); setDomain(''); return result; }, 'Domain added.')}>+</button></div>}</section>
            <section className="wc-panel"><h2>Conversations</h2><button className="wc-outline-button" disabled={!widget.endpoint_id} onClick={() => navigate(`/dashboard/website-chat/inbox?endpoint_id=${encodeURIComponent(widget.endpoint_id)}`)}>Open website inbox</button></section>
            {canManage && <section className="wc-panel"><h2>Danger zone</h2><button className="wc-danger-button" disabled={busy} onClick={() => ask('Disconnect widget?', 'The widget will stop working permanently. Existing conversations remain in the inbox.', () => api.disconnect(widget.id, widget.settings_version), 'Widget disconnected.')}>Disconnect widget</button></section>}
          </>}
        </div>
        <aside className="wc-right-column"><form className="wc-panel wc-configuration" onSubmit={save}><h2>{active ? 'Configuration' : 'Create widget'}</h2><fieldset disabled={disabled} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: 'grid', gap: 14 }}>
          <div className="wc-form-field"><label htmlFor="wc-name">Widget name</label><input id="wc-name" required value={form.name} onChange={e => change('name', e.target.value)}/>{invalid('name')}</div>
          <div className="wc-form-field"><label htmlFor="wc-domains">Allowed domains</label><input id="wc-domains" value={form.domains} onChange={e => change('domains', e.target.value)} placeholder="example.com, www.example.com"/><small>Comma-separated. Required before enabling.</small>{invalid('domains')}</div>
          <div className="wc-form-field"><label htmlFor="wc-greeting">Greeting</label><input id="wc-greeting" required maxLength={300} value={form.greeting} onChange={e => change('greeting', e.target.value)}/>{invalid('greeting')}</div>
          <div className="wc-form-field"><label htmlFor="wc-time">Expected reply time</label><input id="wc-time" maxLength={80} value={form.expected_reply_time} onChange={e => change('expected_reply_time', e.target.value)}/><small>Leave blank to hide.</small>{invalid('expected_reply_time')}</div>
          <div className="wc-form-field"><label htmlFor="wc-color">Brand color</label><div className="wc-color-row"><input id="wc-color" type="color" value={form.brand_color} onChange={e => change('brand_color', e.target.value)}/><span>{form.brand_color}</span></div>{invalid('brand_color')}</div>
          <label><input type="checkbox" checked={form.ai_enabled} onChange={e => change('ai_enabled', e.target.checked)}/> Let the AI answer</label>
          <div className="wc-form-field"><label>Quick replies ({form.quick_replies.length}/5)</label>{form.quick_replies.map((r,i) => <div className="wc-quick-reply-row" key={r}><span>{r}</span><button type="button" aria-label={`Remove ${r}`} onClick={() => change('quick_replies', form.quick_replies.filter((_,j) => i !== j))}><Trash2 size={14}/></button></div>)}<div className="wc-add-reply"><input aria-label="New quick reply" maxLength={40} value={reply} onChange={e => setReply(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addReply(); } }}/><button type="button" onClick={addReply} disabled={!reply.trim() || form.quick_replies.length >= 5}>+</button></div>{invalid('quick_replies')}</div>
          {canManage && <button className="wc-primary-button" type="submit" disabled={busy}><Save size={15}/>{busy ? 'Saving…' : active ? 'Save Settings' : 'Create Widget'}</button>}
        </fieldset></form><section className="wc-panel wc-preview-panel"><h2>Preview</h2><div className="wc-chat-preview"><div className="wc-chat-preview-header" style={{ backgroundColor: form.brand_color }}>{active && widget.icon_url ? <img src={widget.icon_url} alt=""/> : <MessageCircle size={17}/>}<strong>Bellbee Assistant</strong></div><div className="wc-chat-preview-body"><div className="wc-chat-bubble" style={{ background: '#f3ede1', color: '#10372a' }}>{form.greeting}</div><small>{form.expected_reply_time}</small><div className="wc-preview-quick-replies">{form.quick_replies.map(r => <span key={r}>{r}</span>)}</div></div></div><p className="wc-preview-note">AI answers business information only. No orders, bookings or request capture.</p></section></aside>
      </div>}
    </>}
    {confirm && <Modal title={confirm.title} description={confirm.text} error={confirmError} onClose={() => { if (!busy) setConfirm(null); }} footer={<><button className="wc-outline-button" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button><button className="wc-danger-button" disabled={busy} onClick={confirm.action}>{busy ? 'Working…' : 'Confirm'}</button></>}/>}
  </div>;
}
