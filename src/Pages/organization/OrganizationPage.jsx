import {useCallback,useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {useAuth} from '../../context/AuthContext';
import {organizationsApi as api} from '../../services/dashboard/organizations.api';
import {workspacesApi} from '../../services/dashboard/workspaces.api';
import {Button,ErrorText,Field,Header,Panel,Pill,PageEnd,useMutation,usePage} from '../../components/dashboard/campaigns/ReleaseUI';

const defaultGrant=(workspace_id,role,catalog)=>({workspace_id,role,permissions:(catalog.roles.find(r=>r.role===role)?.permissions||[]).filter(p=>p.default_enabled).map(p=>p.key)});
function GrantEditor({workspaces,catalog,value,onChange}){
  function switchRole(id,role){onChange([...value.filter(g=>g.workspace_id!==id),...(role?[defaultGrant(id,role,catalog)]:[])]);}
  function toggle(grant,key,checked){
    const rules=catalog.roles.find(r=>r.role===grant.role)?.permissions||[];
    const keys=new Set(grant.permissions);
    function add(k){if(keys.has(k))return;keys.add(k);const rule=rules.find(p=>p.key===k);(rule?.requires||[]).forEach(add);}
    if(checked)add(key);else{keys.delete(key);let changed=true;while(changed){changed=false;for(const r of rules)if(keys.has(r.key)&&(r.requires||[]).some(k=>!keys.has(k))){keys.delete(r.key);changed=true;}}}
    onChange(value.map(g=>g.workspace_id===grant.workspace_id?{...g,permissions:[...keys]}:g));
  }
  if(!catalog)return <p>Loading permission catalog…</p>;
  return <div className="cr-page">{workspaces.map(w=>{const grant=value.find(g=>g.workspace_id===w.id);return <fieldset className="cr-fieldset" key={w.id}><legend>{w.name} · {w.status}</legend><Field label="Workspace access"><select value={grant?.role||''} onChange={e=>switchRole(w.id,e.target.value)}><option value="">No access</option><option value="viewer">Viewer</option><option value="support_agent">Support Agent</option></select></Field>{grant&&<div className="cr-grid">{(catalog.roles.find(r=>r.role===grant.role)?.permissions||[]).map(p=><label key={p.key} className="cr-check"><input type="checkbox" checked={grant.permissions.includes(p.key)} onChange={e=>toggle(grant,p.key,e.target.checked)}/>{p.label}</label>)}</div>}</fieldset>;})}{value.some(g=>!workspaces.some(w=>w.id===g.workspace_id))&&<p role="alert">Some existing grants reference workspaces outside this list. They are preserved unless the member is promoted to Admin.</p>}</div>;
}
function MemberEditor({org,member,workspaces,catalog,close,changed}){
  const [name,setName]=useState(''),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[role,setRole]=useState(member?.role||'member'),[grants,setGrants]=useState(member?.workspace_grants||[]);
  const mut=useMutation(),createKey=useRef(crypto.randomUUID());
  const canPromote=org.can_manage_admins===true;
  function change(set){return e=>{set(e.target.value);createKey.current=crypto.randomUUID();};}
  function save(e){e.preventDefault();
    const workspace_grants=role==='admin'?[]:grants;
    if(!member){const body={full_name:name.trim(),email:email.trim(),temporary_password:password,role,workspace_grants};mut.run(()=>api.create(org.id,body,createKey.current),r=>{setPassword('');changed(r.member);});}
    else if(role!==member.role){mut.run(()=>api.role(org.id,member.id,{role,expected_version:member.version,workspace_grants}),r=>changed(r.member));}
    else if(role==='member'){mut.run(()=>api.grants(org.id,member.id,{expected_version:member.version,workspace_grants}),r=>changed(r.member));}
  }
  return <Panel><h2>{member?'Edit '+member.full_name:'Invite team member'}</h2><ErrorText value={mut.error}/><form className="cr-page" onSubmit={save}>
    {!member&&<div className="cr-grid"><Field label="Full name"><input required maxLength={100} value={name} onChange={change(setName)}/></Field><Field label="Email"><input required type="email" value={email} onChange={change(setEmail)}/></Field><Field label="Temporary password"><input required type="password" autoComplete="new-password" value={password} onChange={change(setPassword)}/></Field></div>}
    <Field label="Organization role"><select value={role} disabled={!canPromote} onChange={change(setRole)}><option value="member">Team member (workspace grants)</option>{canPromote||role==='admin'?<option value="admin">Organization Admin</option>:null}</select></Field>
    {role==='admin'?<p>Admins have access to all organization workspaces. They cannot manage owners or other admins.</p>:<GrantEditor value={grants} onChange={g=>{setGrants(g);createKey.current=crypto.randomUUID();}} workspaces={workspaces} catalog={catalog}/>}
    <div className="cr-actions"><button className="cr-button cr-primary" disabled={mut.busy||!catalog||(member?.role==='admin'&&role==='admin')} type="submit">{member?'Save access':'Invite member'}</button><Button disabled={mut.busy} onClick={close}>Cancel</Button></div>
  </form></Panel>;
}
function Team({org,workspaces}){
  const [status,setStatus]=useState(''),[catalog,setCatalog]=useState(null),[error,setError]=useState(''),[editor,setEditor]=useState(null),[creating,setCreating]=useState(false),[reason,setReason]=useState(''),[target,setTarget]=useState(null);
  const mut=useMutation();const load=useCallback((query,signal)=>api.members(org.id,query,signal),[org.id]);const page=usePage(load,{status});
  useEffect(()=>{const c=new AbortController();api.catalog(org.id,c.signal).then(v=>{if(!c.signal.aborted)setCatalog(v);}).catch(e=>{if(!c.signal.aborted)setError(e.message);});return()=>c.abort();},[org.id]);
  const update=()=>{setEditor(null);setCreating(false);setTarget(null);page.reload();};
  const manageable=m=>m.role!=='owner'&&m.status!=='removed'&&(m.role!=='admin'||org.can_manage_admins);
  const action=(m,a)=>{if(['disable','remove'].includes(a)){setTarget({m,a});setReason('');return;}if(window.confirm(a.replaceAll('-',' ')+' for '+m.full_name+'?'))mut.run(()=>api.action(org.id,m.id,a,a==='password-reset'?undefined:{expected_version:m.version}),update);};
  return <><Panel><div className="cr-row"><h2>Team members</h2><Button primary disabled={!catalog||mut.busy} onClick={()=>{setCreating(true);setEditor(null);}}>Invite team member</Button></div><ErrorText value={error||mut.error}/><Field label="Member status"><select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Current members</option>{['active','pending','disabled','removed'].map(s=><option key={s}>{s}</option>)}</select></Field>
    <div className="cr-table-wrap"><table className="cr-table"><thead><tr><th>Member</th><th>Role</th><th>Status</th><th>Workspace grants</th><th>Actions</th></tr></thead><tbody>{page.items.map(m=><tr key={m.id}><td><strong>{m.full_name}</strong><div>{m.email}</div></td><td>{m.role}</td><td><Pill value={m.status}/></td><td>{m.role==='member'?m.workspace_grants?.length:'All workspaces'}</td><td><div className="cr-actions">{manageable(m)&&<><Button disabled={mut.busy} onClick={()=>mut.run(()=>api.member(org.id,m.id),r=>{setEditor(r.member);setCreating(false);})}>Manage access</Button>{m.status==='pending'&&<Button disabled={mut.busy} onClick={()=>action(m,'resend-invitation')}>Resend invite</Button>}{m.status==='active'&&<><Button disabled={mut.busy} onClick={()=>action(m,'password-reset')}>Password reset</Button><Button disabled={mut.busy} onClick={()=>action(m,'disable')}>Disable</Button></>}{m.status==='disabled'&&<Button disabled={mut.busy} onClick={()=>action(m,'enable')}>Enable</Button>}<Button disabled={mut.busy} onClick={()=>action(m,'remove')}>Remove</Button></>}</div></td></tr>)}</tbody></table></div><PageEnd page={page}/></Panel>
    {target&&<Panel><h3>{target.a} {target.m.full_name}</h3><Field label="Reason"><textarea maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></Field><div className="cr-actions"><Button primary disabled={!reason.trim()||mut.busy} onClick={()=>mut.run(()=>api.action(org.id,target.m.id,target.a,{expected_version:target.m.version,reason:reason.trim()}),update)}>Confirm</Button><Button onClick={()=>setTarget(null)}>Cancel</Button></div></Panel>}
    {(creating||editor)&&<MemberEditor key={editor?.id||'create'} org={org} member={editor} catalog={catalog} workspaces={workspaces} close={()=>{setEditor(null);setCreating(false);}} changed={update}/>}
  </>;
}
function OrganizationDetail({id,workspaces}){
  const [org,setOrg]=useState(null),[error,setError]=useState(''),[name,setName]=useState(''),[country,setCountry]=useState('');
  const mut=useMutation();
  useEffect(()=>{const c=new AbortController();api.current(id,c.signal).then(o=>{if(!c.signal.aborted){setOrg(o);setName(o.name);setCountry(o.country||'');}}).catch(e=>{if(!c.signal.aborted)setError(e.message);});return()=>c.abort();},[id]);
  if(!org)return <Panel><ErrorText value={error}/>{!error&&'Loading organization…'}</Panel>;
  return <><Panel><div className="cr-row"><h2>{org.name}</h2><Pill value={org.setup_status}/><Pill value={org.role}/></div>{org.role==='owner'&&<form className="cr-page" onSubmit={e=>{e.preventDefault();mut.run(()=>api.update(id,{name:name.trim(),country:country.trim().toUpperCase()||null,expected_version:org.version}),setOrg);}}><div className="cr-grid"><Field label="Organization name"><input required value={name} onChange={e=>setName(e.target.value)}/></Field><Field label="Country (two-letter code)"><input maxLength={2} value={country} onChange={e=>setCountry(e.target.value)}/></Field></div><ErrorText value={mut.error}/><button className="cr-button cr-primary" type="submit" disabled={mut.busy}>Save organization</button></form>}</Panel><Panel><h2>Workspaces</h2>{workspaces.map(w=><div className="cr-row" key={w.id}><strong>{w.name}</strong><Pill value={w.status}/><small>{w.role}</small></div>)}{!workspaces.length&&<p>No granted workspaces.</p>}</Panel>{org.can_manage_members&&<Team org={org} workspaces={workspaces}/>}</>;
}
export default function OrganizationPage(){
  const {signOut}=useAuth();const [items,setItems]=useState([]),[id,setId]=useState(''),[workspaces,setWorkspaces]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  useEffect(()=>{const c=new AbortController();Promise.all([api.list(c.signal),workspacesApi.list(c.signal)]).then(([a,w])=>{if(!c.signal.aborted){setItems(a.items);setId(a.items[0]?.id||'');setWorkspaces(w.items);}}).catch(e=>{if(!c.signal.aborted)setError(e.message);}).finally(()=>{if(!c.signal.aborted)setLoading(false);});return()=>c.abort();},[]);
  return <main className="cr-shell"><div className="cr-page"><Header title="Organization & Team" description="Manage your organization and per-workspace team permissions."><Link className="cr-button" to="/dashboard">Dashboard</Link><Link className="cr-button" to="/team-invitations">Invitations</Link><Button onClick={signOut}>Sign out</Button></Header><ErrorText value={error}/>{loading?<Panel>Loading organizations…</Panel>:<Panel><Field label="Organization"><select value={id} onChange={e=>setId(e.target.value)}><option value="">Select organization</option>{items.map(o=><option key={o.id} value={o.id}>{o.name} ({o.role})</option>)}</select></Field></Panel>}{id&&<OrganizationDetail key={id} id={id} workspaces={workspaces.filter(w=>w.organization_id===id)}/>}</div></main>;
}