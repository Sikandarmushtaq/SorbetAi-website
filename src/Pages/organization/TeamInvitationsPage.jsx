import {useEffect,useState} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import {useAuth} from '../../context/AuthContext';
import {organizationsApi as api} from '../../services/dashboard/organizations.api';
import {workspacesApi} from '../../services/dashboard/workspaces.api';
import {Button,ErrorText,Header,Panel,useMutation} from '../../components/dashboard/campaigns/ReleaseUI';

export default function TeamInvitationsPage(){
  const [params,setParams]=useSearchParams();
  const invitationId=params.get('invitation');
  const {syncUser}=useAuth();
  const [items,setItems]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[revision,refresh]=useState(0);
  const mut=useMutation();
  useEffect(()=>{
    const c=new AbortController();
    setError('');
    api.invitations(c.signal).then(d=>{
      if(!c.signal.aborted){
        if(!Array.isArray(d?.items))throw new Error('Invalid invitation list.');
        setItems(d.items);
      }
    }).catch(e=>{if(!c.signal.aborted)setError(e.message);});
    return()=>c.abort();
  },[revision]);

  function decide(i,action){
    setNotice('');
    mut.run(async()=>{
      try{
        await api.decision(i.id,action,i.version);
      }catch(e){
        if(e.code==='INVITATION_EXPIRED'||e.status===410)refresh(n=>n+1);
        throw e;
      }
      if(invitationId===i.id){
        const next=new URLSearchParams(params);next.delete('invitation');setParams(next,{replace:true});
      }
      setItems(old=>old?.filter(item=>item.id!==i.id)||[]);
      refresh(n=>n+1);
      if(action==='accept'){
        // Both endpoints are account-scoped. The dashboard WorkspaceGate
        // loads current/access for the newly selected accessible workspace.
        const results=await Promise.allSettled([syncUser(),workspacesApi.list()]);
        setNotice(results.some(r=>r.status==='rejected')
          ? 'Invitation accepted. Open Dashboard to reload your workspace access.'
          : 'Invitation accepted. Open Dashboard to access your workspaces.');
      }else setNotice('Invitation declined.');
    },undefined,{success:action==='accept'?'Invitation accepted':'Invitation declined'});
  }

  const missing=Boolean(invitationId&&items!==null&&!error&&!items.some(i=>i.id===invitationId));
  return <main className="cr-shell"><div className="cr-page">
    <Header title="Team invitations" description="Accept or decline invitations for your existing account.">
      <Link className="cr-button" to="/organizations">Organization</Link><Link className="cr-button" to="/dashboard">Dashboard</Link>
    </Header>
    <ErrorText value={error||mut.error}/>
    {error&&<Button onClick={()=>refresh(n=>n+1)}>Refresh invitations</Button>}
    {notice&&<p role="status">{notice}</p>}
    {missing&&<ErrorText value="This invitation is no longer available"/>}
    <Panel>{items===null?(error?'Unable to load invitations.':'Loading…'):!items.length?'No pending invitations.':items.map(i=>
      <div className="cr-row" key={i.id} style={i.id===invitationId?{outline:'2px solid #17745e',outlineOffset:2,borderRadius:8,padding:12}:undefined}>
        <div><strong>{i.organization_name}</strong>{i.id===invitationId&&<p>Invitation from your email</p>}<p>{i.role} · expires {new Date(i.expires_at).toLocaleString()}</p></div>
        <div className="cr-actions">{['accept','decline'].map(a=><Button key={a} primary={a==='accept'} disabled={mut.busy} onClick={()=>decide(i,a)}>{a}</Button>)}</div>
      </div>)}</Panel>
  </div></main>;
}
