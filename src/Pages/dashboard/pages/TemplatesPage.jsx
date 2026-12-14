import './TemplatesPage.css';
import { useEffect, useState, useCallback, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { FileText, Info, RefreshCw } from 'lucide-react';
import { templatesApi } from '../../../services/dashboard/templates.api';

function statusClass(status) {
  const value = String(status || '').toLowerCase();
  return value === 'approved' || value === 'rejected' ? value : 'pending';
}
export default function TemplatesPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const requested = params.get('endpoint_id') || '';
  const [endpoints, setEndpoints] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const load = useCallback(async (refresh = false) => {
    const current = ++generation.current;
    setLoading(true); setError(''); setTemplates([]);
    try {
      const numbers = await templatesApi.listEndpoints();
      if (current !== generation.current) return;
      setEndpoints(numbers);
      const selected = numbers.find(item => item.id === requested) || (!requested && numbers.length === 1 ? numbers[0] : null);
      if (requested && !selected) throw new Error('The selected WhatsApp number is not connected. Select another number.');
      if (selected) {
        const data = await templatesApi.list(selected.id, refresh);
        if (current === generation.current) setTemplates(data.items || []);
      }
    } catch (failure) { if (current === generation.current) setError(failure.message || 'Unable to load templates.'); }
    finally { if (current === generation.current) setLoading(false); }
  }, [requested]);
  useEffect(() => { load(); return () => { generation.current += 1; }; }, [load]);
  const selected = endpoints.find(item => item.id === requested) || (!requested && endpoints.length === 1 ? endpoints[0] : null);
  return <div className="tp-page">
    <div className="tp-page-header"><div><h1>Message Templates</h1><p>View your connected WhatsApp number's Meta message templates.</p></div><div className="tp-page-actions"><button type="button" className="tp-secondary" disabled={loading} onClick={() => load(true)}><RefreshCw size={14} /> Refresh</button></div></div>
    {error && <div className="tp-api-warning" role="alert">{error}</div>}
    {endpoints.length > 0 && <div className="tp-meta-info"><div className="tp-template-details"><strong>WhatsApp number</strong><select aria-label="WhatsApp number" className="tp-secondary" value={selected?.id || ''} disabled={loading} onChange={event => setParams(previous => { const next = new URLSearchParams(previous); if (event.target.value) next.set('endpoint_id', event.target.value); else next.delete('endpoint_id'); return next; })}><option value="">Select a number</option>{endpoints.map(item => <option key={item.id} value={item.id}>{item.display_name || item.address_e164} {item.display_name ? item.address_e164 : ''}</option>)}</select></div></div>}
    {loading ? <div className="tp-empty"><FileText size={30} /><p>Loading templates…</p></div> : error ? null : !endpoints.length ? <div className="tp-empty"><FileText size={30} /><strong>No connected WhatsApp number</strong><button className="tp-secondary" type="button" onClick={() => navigate('/dashboard/whatsapp')}>Manage WhatsApp</button></div> : !selected ? <div className="tp-empty"><p>Select a number to load its templates.</p></div> : !templates.length ? <div className="tp-empty"><FileText size={30} /><strong>No templates returned</strong></div> : <div className="tp-template-list">{templates.map(item => <div className="tp-template-row" key={`${item.id}-${item.language}`}><div className="tp-template-row-icon"><FileText size={19} /></div><div className="tp-template-details"><strong>{item.name}</strong><small>{item.category} · {item.language}</small>{(item.components || []).filter(part => typeof part.text === 'string').map((part, i) => <p className="tp-rejection" key={i}>{part.type}: {part.text}</p>)}{item.variables?.length > 0 && <small>Variables: {item.variables.join(', ')}</small>}</div><span className={`tp-status tp-status-${statusClass(item.status)}`}>{item.status}</span></div>)}</div>}
    <div className="tp-meta-info"><div className="tp-meta-info-icon"><Info size={17} /></div><div><strong>Meta template management</strong><p>Only APPROVED templates can be sent. Refresh retrieves the latest Meta status. Template creation and editing are not available through this backend API.</p></div></div>
  </div>;
}