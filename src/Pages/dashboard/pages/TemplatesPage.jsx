import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { validateTemplateBody } from '../../../utils/templateValidation';
import { templatesApi } from '../../../services/dashboard/templates.api';
import { campaignReleaseApi as api } from '../../../services/dashboard/campaignRelease.api';
import { Button, ErrorText, Field, Header, Panel, Pill, PageEnd, useMutation, usePage, usePermission, useReleaseConfig } from '../../../components/dashboard/campaigns/ReleaseUI';

const blank = endpoint_id => ({endpoint_id,name:'',language:'en_US',category:'utility',header:{type:'none'},body:'',footer:'',buttons:[],examples:{}});
const variableKeys = draft => {
  const keys = (text,prefix) => [...new Set(Array.from(String(text||'').matchAll(/\{\{(\d+)\}\}/g),m=>prefix+m[1]))];
  return [...keys(draft.header?.text,'header.'),...keys(draft.body,'body.'),...draft.buttons.flatMap((b,i)=>keys(b.url,'button.'+i+'.'))];
};
function editorData(t, endpoint) {
  return {...blank(endpoint),name:t.name,language:t.language,category:t.category,header:{type:t.header?.type||'none',...(t.header?.type==='text'?{text:t.header.text||''}:{})},body:t.body||'',footer:t.footer||'',buttons:(t.buttons||[]).map(({type,text,url,phone_number})=>({type,text,...(type==='url'?{url}:type==='phone_number'?{phone_number}:{})})),examples:Object.fromEntries((t.variables||[]).map(v=>[v.key,v.example||'']))};
}
export default function TemplatesPage(){
  const [params,setParams]=useSearchParams();
  const [endpoint,setEndpoint]=useState(params.get('endpoint_id')||''),[numbers,setNumbers]=useState([]),[numberError,setNumberError]=useState('');
  const [q,setQ]=useState(''),[status,setStatus]=useState(''),[category,setCategory]=useState(''),[sendable,setSendable]=useState('');
  const [selected,setSelected]=useState(null),[draft,setDraft]=useState(null),[original,setOriginal]=useState(null),[file,setFile]=useState(null);
  const canManage=usePermission('templates:manage'),{config,error:configError}=useReleaseConfig(),mutation=useMutation();
  const manage=canManage&&config?.enabled===true;
  const page=usePage(api.templates,{endpoint_id:endpoint,q,status,category,sendable});
  const templateId=params.get('id');
  const draftBodyError=draft?validateTemplateBody(draft.body):'';
  const selectedBodyError=selected?.status==='draft'?validateTemplateBody(selected.body):'';
  useEffect(()=>{ if (!canManage) return;let live=true;templatesApi.listEndpoints().then(v=>{if(live)setNumbers(v);}).catch(e=>{if(live)setNumberError(e.message);});return()=>{live=false;};},[canManage]);
  useEffect(()=>{if(!templateId)return;const c=new AbortController();api.template(templateId,c.signal).then(t=>{if(!c.signal.aborted)setSelected(t);}).catch(e=>{if(!c.signal.aborted)setNumberError(e.message);});return()=>c.abort();},[templateId]);
  const select=t=>{mutation.setError('');setSelected(t);setDraft(null);setFile(null);setParams(p=>{const n=new URLSearchParams(p);if(t)n.set('id',t.id);else n.delete('id');return n;});};
  function update(k,v){setDraft(d=>({...d,[k]:v}));}
  async function save(e){
    e.preventDefault();
    if(!manage||!draft)return;
    const bodyError=validateTemplateBody(draft.body);
    if(bodyError){mutation.setError(bodyError);return;}
    const body={...draft,header:draft.header.type==='none'?null:draft.header,body:draft.body||null,footer:draft.footer||null,examples:Object.fromEntries(variableKeys(draft).filter(k=>draft.examples[k]).map(k=>[k,draft.examples[k]]))};
    const old=original?{...original,header:original.header.type==='none'?null:original.header,body:original.body||null,footer:original.footer||null,examples:Object.fromEntries(variableKeys(original).filter(k=>original.examples[k]).map(k=>[k,original.examples[k]]))}:null;
    const changed=old?Object.fromEntries(Object.entries(body).filter(([k,v])=>JSON.stringify(old[k])!==JSON.stringify(v))):body;
    if(old&&!Object.keys(changed).length){setDraft(null);return;}
    await mutation.run(()=>selected?api.updateTemplate(selected.id,changed):api.createTemplate(body,mutation.key('create-template',body)),t=>{mutation.done('create-template',body);select(t);page.reload();},{success:selected?'Template changes saved':'Template draft created'});
  }
  const action=(fn,success)=>mutation.run(fn,t=>{select(t);page.reload();},{success});
  function submitDraft(){
    if(!manage||selected?.status!=='draft'||mutation.busy)return;
    const error=validateTemplateBody(selected.body);
    if(error){mutation.setError(error);return;}
    if(window.confirm('Submit this draft to Meta for approval?')){
      action(()=>api.submitTemplate(selected.id,mutation.key('submit',selected.id)),'Template submission processed');
    }
  }
  return <div className="cr-page"><Header title="Message Templates" description="Manage WhatsApp account templates and Meta approval status."><Button disabled={page.loading} onClick={()=>{page.reload();if(selected)mutation.run(()=>api.template(selected.id),setSelected,{success:"Template refreshed"});}}>Refresh</Button>{manage&&<Button primary disabled={!numbers.length||mutation.busy} onClick={()=>{select(null);setDraft(blank(endpoint||numbers[0]?.id));setOriginal(null);}}>New template</Button>}</Header>
    <ErrorText value={numberError||configError}/>{!draft&&!selected&&<ErrorText value={mutation.error}/>}{canManage&&!manage&&<p className="cr-muted">Template changes are unavailable while campaign features are disabled. Templates remain readable.</p>}
    <Panel><div className="cr-grid">
      {canManage&&<Field label="WhatsApp number"><select value={endpoint} onChange={e=>setEndpoint(e.target.value)}><option value="">All numbers</option>{numbers.map(n=><option key={n.id} value={n.id}>{n.display_name||n.address_e164||n.id}</option>)}</select></Field>}
      <Field label="Search"><input value={q} onChange={e=>setQ(e.target.value)}/></Field><Field label="Status"><select value={status} onChange={e=>setStatus(e.target.value)}><option value="">All</option>{['draft','pending','approved','rejected','paused','disabled','pending_deletion','archived'].map(s=><option key={s}>{s}</option>)}</select></Field>
      <Field label="Category"><select value={category} onChange={e=>setCategory(e.target.value)}><option value="">All</option>{['marketing','utility','authentication'].map(s=><option key={s}>{s}</option>)}</select></Field><Field label="Sendability"><select value={sendable} onChange={e=>setSendable(e.target.value)}><option value="">Any</option><option value="true">Sendable</option><option value="false">Not sendable</option></select></Field>
    </div>{manage&&<Button disabled={!endpoint||mutation.busy} onClick={()=>mutation.run(()=>api.sync(endpoint),page.reload,{success:"Template sync request completed"})}>Sync selected number with Meta</Button>}
    <div className="cr-table-wrap"><table className="cr-table"><thead><tr><th>Template</th><th>Category</th><th>Status</th><th>Sendable</th><th/></tr></thead><tbody>{page.items.map(t=><tr key={t.id}><td><strong>{t.name}</strong><div className="cr-muted">{t.language}</div></td><td>{t.category}</td><td><Pill value={t.status}/></td><td>{t.sendable?'Yes':t.not_sendable_reason||'No'}</td><td><Button onClick={()=>select(t)}>Details</Button></td></tr>)}</tbody></table></div><PageEnd page={page}/></Panel>
    {draft&&<Panel><h2>{selected?'Edit template':'Create draft'}</h2><form className="cr-page" onSubmit={save}><div className="cr-grid">
      <Field label="WhatsApp number"><select required disabled={!!selected?.submitted_at} value={draft.endpoint_id} onChange={e=>update('endpoint_id',e.target.value)}>{numbers.map(n=><option key={n.id} value={n.id}>{n.display_name||n.address_e164||n.id}</option>)}</select></Field>
      <Field label="Template name"><input required pattern="[a-z0-9_]+" maxLength={512} disabled={!!selected?.submitted_at} value={draft.name} onChange={e=>update('name',e.target.value)}/></Field><Field label="Language code"><input required value={draft.language} disabled={!!selected?.submitted_at} onChange={e=>update('language',e.target.value)}/></Field>
      <Field label="Category"><select value={draft.category} disabled={selected?.status==='approved'} onChange={e=>update('category',e.target.value)}><option value="utility">Utility</option><option value="marketing">Marketing</option></select></Field>
      <Field label="Header type"><select value={draft.header.type} onChange={e=>update('header',{type:e.target.value})} disabled={!!selected?.submitted_at&&['image','video','document'].includes(draft.header.type)}>{['none','text','image','video','document'].map(t=><option key={t}>{t}</option>)}</select></Field>
      {draft.header.type==='text'&&<Field label="Header text"><input maxLength={60} value={draft.header.text||''} onChange={e=>update('header',{type:'text',text:e.target.value})}/></Field>}</div>
      <Field label="Message body (use {{1}}, {{2}} for variables)"><textarea required maxLength={1024} value={draft.body} aria-invalid={Boolean(draft.body.trim()&&draftBodyError)} aria-describedby="template-body-hint" onChange={e=>update('body',e.target.value)}/></Field><p id="template-body-hint" className="cr-muted">Add message text before and after variables, for example: Hello {'{{1}}'}, your order is ready.</p>{draft.body.trim()&&<ErrorText value={draftBodyError}/>}<Field label="Footer"><input maxLength={60} value={draft.footer} onChange={e=>update('footer',e.target.value)}/></Field>
      <h3>Buttons</h3>{draft.buttons.map((b,i)=><div className="cr-grid" key={i}><Field label="Type"><select value={b.type} onChange={e=>update('buttons',draft.buttons.map((x,j)=>j===i?{type:e.target.value,text:x.text}:x))}>{['quick_reply','url','phone_number'].map(x=><option key={x}>{x}</option>)}</select></Field>{['text',...(b.type==='url'?['url']:b.type==='phone_number'?['phone_number']:[])].map(k=><Field key={k} label={k}><input required value={b[k]||''} onChange={e=>update('buttons',draft.buttons.map((x,j)=>j===i?{...x,[k]:e.target.value}:x))} maxLength={k==='text'?40:2000}/></Field>)}<Button onClick={()=>update('buttons',draft.buttons.filter((_,j)=>j!==i))}>Remove button</Button></div>)}
      <Button disabled={draft.buttons.length>=10} onClick={()=>update('buttons',[...draft.buttons,{type:'quick_reply',text:''}])}>Add button</Button>
      {variableKeys(draft).map(k=><Field key={k} label={'Example: '+k}><input value={draft.examples[k]||''} onChange={e=>update('examples',{...draft.examples,[k]:e.target.value})}/></Field>)}
      <div className="cr-preview">{draft.header.text}{'\n'}{draft.body}{'\n'}{draft.footer}</div>
      <ErrorText value={mutation.error}/><div className="cr-actions"><button className="cr-button cr-primary" disabled={mutation.busy||!manage||Boolean(draftBodyError)} type="submit">{selected?'Save changes':'Save draft'}</button><Button disabled={mutation.busy} onClick={()=>setDraft(null)}>Cancel edit</Button></div>
    </form></Panel>}
    {selected&&!draft&&<Panel><div className="cr-row"><h2>{selected.name}</h2><Pill value={selected.status}/><Button onClick={()=>select(null)}>Close</Button></div><div className="cr-preview">{selected.header?.text}{'\n'}{selected.body}{'\n'}{selected.footer}{(selected.buttons||[]).map((b,i)=><p key={i}>{b.text}</p>)}</div>
      {selected.header?.url&&<a className="cr-link" href={selected.header.url} target="_blank" rel="noreferrer">View uploaded header</a>}{selected.rejection_reason&&<ErrorText value={selected.rejection_reason}/>}<p>{selected.not_sendable_reason||''}</p>{selected.pending_category&&<p>Pending category: {selected.pending_category.category} ({selected.pending_category.effective_at})</p>}
      {!!selected.locked_by_campaigns?.length&&<p>Used by: {selected.locked_by_campaigns.map(c=>c.name).join(', ')}</p>}
      <ErrorText value={mutation.error}/>{manage&&<><ErrorText value={selectedBodyError}/><div className="cr-actions">{selected.can_edit&&<Button onClick={()=>{const data=editorData(selected,selected.endpoint_ids?.[0]||endpoint);setDraft(data);setOriginal(data);}}>Edit</Button>}{selected.status==='draft'&&<Button primary disabled={mutation.busy||Boolean(selectedBodyError)} onClick={submitDraft}>Submit to Meta</Button>}{selected.can_delete&&<Button disabled={mutation.busy} onClick={()=>{if(window.confirm('Delete this template and its Meta copy?'))mutation.run(()=>api.deleteTemplate(selected.id),()=>{select(null);page.reload();},{success:"Template deletion request completed"});}}>Delete</Button>}</div>
      {['image','video','document'].includes(selected.header?.type)&&<div className="cr-actions"><input type="file" accept={selected.header.type==='image'?'image/png,image/jpeg':selected.header.type==='video'?'video/mp4':'application/pdf'} onChange={e=>setFile(e.target.files[0])}/><Button disabled={!file||mutation.busy} onClick={()=>{if(file.size>(selected.header.type==='image'?5:10)*1024*1024){mutation.setError('Header file exceeds the maximum size.');return;}action(()=>api.uploadHeader(selected.id,file),"Template header uploaded");}}>Upload header</Button></div>}</>}
    </Panel>}
  </div>;
}