import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {organizationsApi as api} from '../../services/dashboard/organizations.api';
import {Button,ErrorText,Header,Panel,useMutation} from '../../components/dashboard/campaigns/ReleaseUI';
export default function TeamInvitationsPage(){
 const [items,setItems]=useState(null),[error,setError]=useState(''),[revision,refresh]=useState(0);const mut=useMutation();
 useEffect(()=>{const c=new AbortController();api.invitations(c.signal).then(d=>{if(!c.signal.aborted)setItems(d.items);}).catch(e=>{if(!c.signal.aborted)setError(e.message);});return()=>c.abort();},[revision]);
 return <main className="cr-shell"><div className="cr-page"><Header title="Team invitations" description="Accept or decline invitations for your existing account."><Link className="cr-button" to="/organizations">Organization</Link><Link className="cr-button" to="/dashboard">Dashboard</Link></Header><ErrorText value={error||mut.error}/><Panel>{items===null?'Loading…':!items.length?'No pending invitations.':items.map(i=><div className="cr-row" key={i.id}><div><strong>{i.organization_name}</strong><p>{i.role} · expires {new Date(i.expires_at).toLocaleString()}</p></div><div className="cr-actions">{['accept','decline'].map(a=><Button key={a} primary={a==='accept'} disabled={mut.busy} onClick={()=>mut.run(()=>api.decision(i.id,a,i.version),()=>refresh(n=>n+1))}>{a}</Button>)}</div></div>)}</Panel></div></main>;
}