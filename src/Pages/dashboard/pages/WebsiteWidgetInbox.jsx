import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { websiteChatApi } from '../../../services/dashboard/website-chat.api';
import { PageHeader, Panel, SearchInput } from '../../../components/dashboard/common/DashboardUI';

const nameOf = x => x.customer_name || x.customer?.full_name || x.customer?.name || 'Website visitor';
const textOf = x => { const m = x.last_message || x.latest_message; return typeof m === 'string' ? m : m?.text || m?.body || m?.content || ''; };
export default function WebsiteWidgetInbox() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const endpoint = params.get('endpoint_id') || '';
  const [rows,setRows] = useState([]);
  const [query,setQuery] = useState('');
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [selected,setSelected] = useState('');
  const [reload,setReload] = useState(0);
  const load = useCallback(async active => {
    if (!endpoint) { if (active()) { setError('Select a widget first.'); setLoading(false); } return; }
    try {
      const data = await websiteChatApi.conversations(endpoint);
      if (!active()) return;
      const list = Array.isArray(data) ? data : data?.items || data?.conversations || data?.results;
      if (!Array.isArray(list)) throw new Error('Unexpected conversation list response.');
      setRows(list); setError('');
    } catch(e) { if (active()) setError(e.message || 'Unable to load website conversations.'); }
    finally { if (active()) setLoading(false); }
  },[endpoint]);
  useEffect(() => {
    let active = true, timer;
    setRows([]); setSelected(''); setLoading(true); setError('');
    const tick = async () => { await load(() => active); if(active) timer = setTimeout(tick, document.visibilityState === 'visible' ? 5000 : 20000); };
    tick(); return () => { active = false; clearTimeout(timer); };
  },[load,reload]);
  const visible = useMemo(() => rows.filter(x => `${nameOf(x)} ${textOf(x)} ${x.status || ''}`.toLowerCase().includes(query.trim().toLowerCase())),[rows,query]);
  const current = rows.find(x => String(x.id || x.conversation_id) === selected);
  return <main className="dp-page"><button className="dp-secondary-button" onClick={() => navigate('/dashboard/website-chat')}><ArrowLeft size={16}/> Back to Website Chat</button><PageHeader title="Website conversations" description="Conversations for the selected website widget." actions={<button className="dp-secondary-button" onClick={() => setReload(x => x+1)} disabled={loading}><RefreshCw size={16}/> Refresh</button>}/><Panel><SearchInput value={query} onChange={e => setQuery(e.target.value)} placeholder="Search loaded conversations…"/>{loading && <p>Loading conversations…</p>}{error && <p role="alert">{error}</p>}{!loading && !error && !visible.length && <p>No website conversations found.</p>}{visible.map(x => { const id = String(x.id || x.conversation_id || ''); return <div key={id} style={{ padding: 12, borderBottom: '1px solid #10372a22' }}><button className="dp-secondary-button" disabled={!id} onClick={() => setSelected(id)}>{nameOf(x)} · {x.status || 'Conversation'}</button><p>{textOf(x)}</p></div>; })}</Panel>{current && <Panel><h2>{nameOf(current)}</h2>{Array.isArray(current.messages) ? current.messages.map((m,i) => <p key={m.id || i}>{m.role || m.sender_type || 'Message'}: {m.text || m.body || m.content || ''}</p>) : <p>Only the list response is currently available.</p>}<p>Agent reply, assignment and conversation actions require the separate conversation API contract.</p></Panel>}</main>;
}
