import { useState } from 'react';
import { AdminFeedback, InfoItem, useAdminResource } from '../../components/admin/AdminUI';

const metricKeys = ['count','total','total_products','total_services','active_count','active_products','active_services','inactive_products','inactive_services','out_of_stock','ai_ready_count','bookable_count'];
function SummaryPanel({kind,workspaceId}) {
  const {data,loading,error,reload}=useAdminResource(kind==='Products'?'productsSummary':'servicesSummary',{id:workspaceId,list:false,enabled:!!workspaceId});
  const summary=data?.summary ?? data?.[kind.toLowerCase()] ?? data;
  const entries=metricKeys.filter(key=>typeof summary?.[key]==='number').map(key=>[key.replaceAll('_',' '),summary[key]]);
  return <section className="dp-panel bb-admin-panel"><div className="bb-admin-panel-heading"><h2>{kind} summary</h2><button type="button" className="bb-admin-btn bb-admin-btn-light" onClick={reload}>Refresh</button></div>
    <AdminFeedback loading={loading} error={error} onRetry={reload} empty={!entries.length} emptyTitle="No documented counts returned"/>
    {!loading && !error && <div className="bb-admin-details-grid">{entries.map(([label,value])=><InfoItem key={label} label={label} value={value}/>)}</div>}
  </section>;
}
export default function AdminCommerceSummary({workspaceId}) {
  const [input,setInput]=useState(''); const [requested,setRequested]=useState('');
  const id=workspaceId || requested;
  return <>
    {!workspaceId && <section className="dp-panel bb-admin-panel"><h2>Catalogue monitoring</h2><form className="bb-admin-toolbar" onSubmit={e=>{e.preventDefault();setRequested(input.trim());}}><label>Workspace ID <input required value={input} onChange={e=>setInput(e.target.value)} placeholder="Workspace UUID"/></label><button className="bb-admin-btn bb-admin-btn-light" type="submit">Load summaries</button></form></section>}
    {id && <><SummaryPanel kind="Products" workspaceId={id}/><SummaryPanel kind="Services" workspaceId={id}/></>}
  </>;
}
