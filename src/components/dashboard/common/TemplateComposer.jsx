import { useEffect, useRef, useState } from 'react';
import './TemplateComposer.css';

const keyOf = item => JSON.stringify([item.name, item.language]);
const parameterKeys = item => Array.isArray(item?.parameters) ? item.parameters.map(value=>typeof value==='string'?value:value?.key) : Array.isArray(item?.variables)&&item.variables.every(v=>typeof v==='object') ? item.variables.map(v=>v.key) : null;
const approved = item => String(item?.status).toLowerCase()==='approved' && item?.sendable!==false &&
  typeof item.name==='string' && typeof item.language==='string' &&
  (parameterKeys(item) ? parameterKeys(item).every(v=>typeof v==='string'&&v) : Array.isArray(item.variables)&&item.variables.length<=20&&item.variables.every(v=>typeof v==='string'));
const fieldsFor = item => parameterKeys(item) || item.variables;
const recovered = (item, restored) => parameterKeys(item) && restored?.template_parameters ? fieldsFor(item).map(k=>restored.template_parameters[k]??'') : restored?.template_variables || [];


export default function TemplateComposer({ endpointId, load, onSend, busy, forceOpen = false, onTypingChange, onStopTyping, retryRef, restoredTemplate, onRestoredTemplate, optedOut = false }) {
  const [expanded, setExpanded] = useState(false);
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState('');
  const [values, setValues] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const localRetry = useRef(null);
  const retry = retryRef || localRetry;
  const lock = useRef(false);
  const open = forceOpen || expanded;

  useEffect(() => {
    if (!open || !endpointId) return;
    const controller = new AbortController();
    let live = true;
    setItems([]);
    setSelected('');
    setValues([]);
    setLoading(true);
    setError('');
    Promise.resolve().then(() => load(endpointId, refresh > 0, controller.signal)).then(result => {
      if (!live) return;
      if (!Array.isArray(result?.items)) throw new Error('Invalid template list.');
      setItems([...new Map(result.items.filter(item=>approved(item)&&(!optedOut||String(item.category).toLowerCase()!=="marketing")).map(item => [keyOf(item), item])).values()]);
    }).catch(failure => {
      if (live && !controller.signal.aborted) setError(failure?.message || 'Could not load templates.');
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; controller.abort(); };
  }, [open, endpointId, load, refresh, optedOut]);

  useEffect(() => {
    if (restoredTemplate) setExpanded(true);
  }, [restoredTemplate]);

  const restoreApproved = restoredTemplate && items.find(item => item.name === restoredTemplate.template_name && item.language === restoredTemplate.template_language);
  const restoreValues = restoreApproved ? recovered(restoreApproved, restoredTemplate) : [];
  const restoreValid = Boolean(restoreApproved && restoreValues.length === fieldsFor(restoreApproved).length);
  function restoreTemplate() {
    if (!restoreValid || busy || loading) return;
    if (selected && !window.confirm('Replace the current template draft with the undone template?')) return;
    retry.current = null;
    setSelected(keyOf(restoreApproved));
    setValues([...restoreValues]);
    onRestoredTemplate?.();
  }
  useEffect(() => {
    if (!open || !restoredTemplate || !restoreValid || selected || busy || loading) return;
    retry.current = null;
    setSelected(keyOf(restoreApproved));
    setValues(recovered(restoreApproved,restoredTemplate));
    onRestoredTemplate?.();
  }, [open, restoredTemplate, restoreValid, restoreApproved, selected, busy, loading, retry, onRestoredTemplate]);

  const template = items.find(item => keyOf(item) === selected);
  const valid = Boolean(template && values.length === fieldsFor(template).length && values.every(value => value.trim() && !/^\{\{\d+\}\}$/.test(value.trim())));

  async function submit(event) {
    event.preventDefault();
    if (!valid || busy || loading || lock.current) return;
    const fields = { message_type: 'template', template_name: template.name, template_language: template.language, ...(parameterKeys(template)?{template_parameters:Object.fromEntries(fieldsFor(template).map((key,i)=>[key,values[i]]))}:{template_variables:[...values]}) };
    const fingerprint = JSON.stringify([endpointId, fields]);
    if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, id: crypto.randomUUID() };
    lock.current = true;
    onStopTyping?.();
    try {
      const sent = await onSend({ client_message_id: retry.current.id, ...fields }, () => { retry.current = null; }, endpointId);
      if (sent) {
        retry.current = null;
        setSelected('');
        setValues([]);
        setExpanded(false);
      }
    } finally { lock.current = false; }
  }

  return <section className="bb-template-composer" aria-label="Approved template composer">
    <div className="bb-template-heading"><button type="button" className="bb-template-toggle" disabled={busy || forceOpen} onClick={() => setExpanded(value => !value)} aria-expanded={open}>{open ? 'Approved templates' : 'Use approved template'}</button>{open && <button type="button" className="bb-template-toggle" disabled={busy || loading || !endpointId} onClick={() => setRefresh(value => value + 1)}>Refresh</button>}</div>
    {restoredTemplate && open && !loading && <div className="bb-template-preview">
      {restoreValid ? <button type="button" className="bb-template-toggle" disabled={busy} onClick={restoreTemplate}>Restore undone template</button> : <small role="status">The undone template is not currently available with the same variables. Refresh to retry.</small>}
      <button type="button" className="bb-template-toggle" disabled={busy} onClick={() => { if (window.confirm('Discard the undone template draft?')) onRestoredTemplate?.(); }}>Discard recovered template</button>
    </div>}
    {open && <form onSubmit={submit} className="bb-template-fields">
      {!endpointId && <small role="alert">Conversation endpoint is unavailable.</small>}
      {loading && <small role="status">Loading approved templates…</small>}
      {error && <small role="alert">{error}</small>}
      {!loading && !error && endpointId && !items.length && <small>No approved templates are available for this endpoint.</small>}
      {items.length > 0 && <label>Template<select aria-label="Approved template" value={selected} disabled={busy || loading} onChange={event => { const next = items.find(item => keyOf(item) === event.target.value); setSelected(event.target.value); setValues(next ? fieldsFor(next).map(() => '') : []); }}><option value="">Select an approved template</option>{items.map(item => <option key={keyOf(item)} value={keyOf(item)}>{item.name} ({item.language})</option>)}</select></label>}
      {template && <><div className="bb-template-preview">{(Array.isArray(template.components) ? template.components : []).filter(part => typeof part.text === 'string').map((part, index) => <p key={index}>{part.text}</p>)}</div>{fieldsFor(template).map((variable, index) => <label key={index}>Variable {variable}<input aria-label={`Template variable ${variable}`} value={values[index] || ''} required disabled={busy} onChange={event => { const value = event.target.value; setValues(previous => previous.map((old, i) => i === index ? value : old)); onTypingChange?.(value); }} onBlur={onStopTyping} /></label>)}<button type="submit" className="bb-template-send" disabled={!valid || busy || loading}>Send template</button></>}
    </form>}
  </section>;
}