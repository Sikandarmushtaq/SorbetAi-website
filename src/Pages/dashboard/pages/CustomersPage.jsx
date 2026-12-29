import { useEffect, useState, useRef } from 'react';
import { useDashboardToast } from '../../../components/dashboard/common/DashboardToastProvider';
import sample from '../../../components/dashboard/campaigns/assets/campaign_contacts_sample.csv';
import { campaignReleaseApi as api } from '../../../services/dashboard/campaignRelease.api';
import { Button, ErrorText, FeatureNotice, Field, Header, Panel, Pill, PageEnd, useMutation, usePage, usePermission, useReleaseConfig } from '../../../components/dashboard/campaigns/ReleaseUI';
function Contacts({config}){
  const toast=useDashboardToast();
  const lastImportNotice=useRef(null);
  const [q,setQ]=useState(''),[consent,setConsent]=useState(''),[listId,setListId]=useState(''),[days,setDays]=useState(''),[picked,setPicked]=useState([]),[file,setFile]=useState(null),[listName,setListName]=useState(''),[importList,setImportList]=useState(''),[confirmed,setConfirmed]=useState(false),[job,setJob]=useState(null);
  const [renaming,setRenaming]=useState(null),[rename,setRename]=useState('');
  const uploadAttempt=useRef(null);
  const mutation=useMutation(),page=usePage(api.contacts,{q,consent,list_id:listId,active_within_days:days}),lists=usePage(api.lists,{limit:100});
  const {reload:reloadContacts}=page, {reload:reloadLists}=lists, {setError:setImportError}=mutation;
  const jobId=job?.id, jobStatus=job?.status;
  useEffect(()=>setPicked([]),[q,consent,listId,days]);
  useEffect(()=>{
    if (!jobId || !["completed","failed"].includes(jobStatus)) return;
    const key=jobId+":"+jobStatus;
    if (lastImportNotice.current===key) return;
    lastImportNotice.current=key;
    if(jobStatus==="failed") toast.error("Contact import failed","Check the import result for details.");
    else if(Number(job?.rejected)>0) toast.warning("Import completed with rejected rows", "Review the import result.");
    else toast.success("Contact import completed");
  },[jobId,jobStatus,job?.rejected,toast]);
  useEffect(()=>{
    if(!jobId||jobStatus!=='processing')return;
    const c=new AbortController();let timer;
    const poll=async()=>{try{const result=await api.importStatus(jobId,c.signal);if(c.signal.aborted)return;setJob(result);if(result.status==='processing')timer=setTimeout(poll,2000);else{reloadContacts();reloadLists();}}catch(e){if(!c.signal.aborted){setImportError(e.message);timer=setTimeout(poll,2000);}}};
    timer=setTimeout(poll,2000);return()=>{c.abort();clearTimeout(timer);};
  },[jobId,jobStatus,reloadContacts,reloadLists,setImportError]);
  const refresh=()=>{page.reload();lists.reload();setPicked([]);};
  function optIn(ids){if(!ids.length||ids.length>500)return;if(window.confirm('Confirm every selected person has explicitly agreed to receive WhatsApp campaign messages.'))mutation.run(()=>api.optIn(ids),r=>{refresh();mutation.setError(r.opted_out_skipped? r.opted_out_skipped+' opted-out contacts were skipped. Restore individually only with new consent.':'');},{success:'Opt-in request processed'});}
  async function upload(e){e.preventDefault();if(!file||!confirmed||(!importList&&!listName.trim()))return;
    if(file.size>config.max_import_bytes){mutation.setError('CSV exceeds the permitted file size.');return;}
    const signature=JSON.stringify([importList,listName,confirmed]);
    if(uploadAttempt.current?.file!==file||uploadAttempt.current.signature!==signature)uploadAttempt.current={file,signature,key:crypto.randomUUID()};
    const body=new FormData();body.append('file',file);body.append('consent_confirmed','true');body.append(importList?'list_id':'list_name',importList||listName.trim());
    await mutation.run(()=>api.importContacts(body,uploadAttempt.current.key),r=>{setJob(r);uploadAttempt.current=null;setConfirmed(false);},{result:r=>({type:"info",title:r?.status==="processing"?"Contact import processing":"Contact import response received"})});
  }
  return <><ErrorText value={mutation.error}/><Panel><h2>Import contacts</h2><p className="cr-muted">UTF-8 CSV · up to {config.max_import_rows?.toLocaleString()} rows and {config.max_import_columns} custom columns. Existing opt-outs are preserved.</p><a href={sample} download="campaign_contacts_sample.csv" className="cr-link">Download CSV sample</a>
    <form className="cr-page" onSubmit={upload}><div className="cr-grid"><Field label="Existing list (optional)"><select value={importList} onChange={e=>setImportList(e.target.value)}><option value="">Create a new list</option>{lists.items.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>{!importList&&<Field label="New list name"><input required maxLength={120} value={listName} onChange={e=>setListName(e.target.value)}/></Field>}<Field label="CSV file"><input type="file" required accept=".csv,text/csv" onChange={e=>setFile(e.target.files[0])}/></Field></div><label className="cr-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I confirm all contacts in this file have opted in.</label><button type="submit" className="cr-button cr-primary" disabled={!confirmed||!file||mutation.busy||job?.status==='processing'}>Import contacts</button></form>
    {job&&<><div className="cr-row"><strong>Import result</strong><Pill value={job.status}/><Button onClick={()=>{mutation.run(()=>api.importStatus(job.id),setJob,{success:"Import result refreshed"});refresh();}}>Refresh result / contacts</Button></div><div className="cr-grid">{['total_rows','imported','duplicates_merged','rejected','opted_out_kept'].map(k=><div className="cr-stat" key={k}><small>{k.replaceAll('_',' ')}</small><strong>{job[k]??'—'}</strong></div>)}</div>{job.errors?.map((e,i)=><p key={i}>Row {e.row}: {e.message||e.code}</p>)}{job.errors_truncated&&<p>Additional row errors were omitted by the server.</p>}</>}
  </Panel><Panel><h2>Contact lists</h2>{lists.items.map(l=><div className="cr-row" key={l.id}><div><strong>{l.name}</strong><p className="cr-muted">{l.member_count} contacts · {(l.columns||[]).join(', ')}</p></div><div className="cr-actions"><Button onClick={()=>setListId(l.id)}>View contacts</Button><Button onClick={()=>{setRenaming(l.id);setRename(l.name);}}>Rename</Button><Button disabled={mutation.busy} onClick={()=>{if(window.confirm('Delete this list? Contacts and consent will be kept.'))mutation.run(()=>api.deleteList(l.id),()=>{if(listId===l.id)setListId('');refresh();},{success:'Contact list deleted'});}}>Delete list</Button></div>{renaming===l.id&&<div className="cr-actions"><input className="cr-input" value={rename} maxLength={120} onChange={e=>setRename(e.target.value)}/><Button disabled={!rename.trim()||mutation.busy} onClick={()=>mutation.run(()=>api.renameList(l.id,rename.trim()),()=>{setRenaming(null);refresh();},{success:"Contact list renamed"})}>Save</Button><Button onClick={()=>setRenaming(null)}>Cancel</Button></div>}</div>)}<PageEnd page={lists}/></Panel>
  <Panel><h2>Contacts</h2><div className="cr-grid"><Field label="Search"><input value={q} onChange={e=>setQ(e.target.value)}/></Field><Field label="Consent"><select value={consent} onChange={e=>setConsent(e.target.value)}><option value="">All</option>{['unknown','opted_in','opted_out'].map(x=><option key={x}>{x}</option>)}</select></Field><Field label="Contact list"><select value={listId} onChange={e=>setListId(e.target.value)}><option value="">All lists</option>{lists.items.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></Field><Field label="Active within days"><input type="number" min="1" max="3650" value={days} onChange={e=>setDays(e.target.value)}/></Field></div><div className="cr-actions"><Button disabled={!picked.length||mutation.busy} onClick={()=>optIn(picked)}>Record opt-in ({picked.length})</Button><Button onClick={refresh}>Refresh</Button></div>
    <div className="cr-table-wrap"><table className="cr-table"><thead><tr><th>Select</th><th>Name / phone</th><th>Consent</th><th>Source</th><th>Lists</th><th>Action</th></tr></thead><tbody>{page.items.map(c=><tr key={c.id}><td><input aria-label={'Select '+(c.name||c.phone)} type="checkbox" checked={picked.includes(c.id)} onChange={e=>setPicked(old=>e.target.checked?[...old,c.id].slice(0,500):old.filter(x=>x!==c.id))}/></td><td><strong>{c.name||'Unnamed contact'}</strong><div>{c.phone||'—'}</div></td><td><Pill value={c.consent}/></td><td>{c.consent_source||'—'}</td><td>{(c.lists||[]).map(l=>l.name).join(', ')}</td><td>{c.consent==='opted_out'?<Button disabled={mutation.busy} onClick={()=>optIn([c.id])}>Restore opt-in</Button>:<Button disabled={mutation.busy} onClick={()=>{if(window.confirm('Record opt-out for this contact?'))mutation.run(()=>api.optOut(c.id),refresh,{success:"Opt-out recorded"});}}>Opt out</Button>}</td></tr>)}</tbody></table></div><PageEnd page={page}/></Panel></>;
}
export default function CustomersPage(){
  const permission=usePermission('campaigns:manage'),{config,error}=useReleaseConfig();
  return <div className="cr-page"><Header title="Customers & Contact Lists" description="Manage WhatsApp contacts, consent and CSV audiences."/>
    {!permission?<Panel>Contact management is not permitted for this workspace role.</Panel>:config?.enabled?<Contacts config={config}/>:<FeatureNotice config={config} error={error}/>}
  </div>;
}