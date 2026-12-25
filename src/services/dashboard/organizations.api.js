import {apiRequest} from '../apiClient';
import { requiredApiPath } from '../apiConfig';
import { queryPath } from './campaignRelease.api';
const base=()=>requiredApiPath(process.env.REACT_APP_API_ORGANIZATIONS_PATH,'REACT_APP_API_ORGANIZATIONS_PATH');
const adminBase=()=>requiredApiPath(process.env.REACT_APP_API_ADMIN_ORGANIZATIONS_PATH,'REACT_APP_API_ADMIN_ORGANIZATIONS_PATH');
const seg=encodeURIComponent;
function call(path,{org,method='GET',body,key,signal}={}){
  return apiRequest(path,{method,body,signal,requireSuccess:true,headers:{...(org?{'X-Organization-Id':org}:{}),...(key?{'Idempotency-Key':key}:{})}});
}
const current=()=>base()+'/current';
const member=id=>current()+'/members/'+seg(id);
export const organizationsApi={
  list:signal=>call(base(),{signal}),
  current:(org,signal)=>call(current(),{org,signal}),
  update:(org,body)=>call(current(),{org,method:'PATCH',body}),
  members:(org,query,signal)=>call(queryPath(current()+'/members',query),{org,signal}),
  member:(org,id,signal)=>call(member(id),{org,signal}),
  catalog:(org,signal)=>call(current()+'/permission-catalog',{org,signal}),
  create:(org,body,key)=>call(current()+'/members',{org,method:'POST',body,key}),
  grants:(org,id,body)=>call(member(id)+'/workspace-grants',{org,method:'PUT',body}),
  role:(org,id,body)=>call(member(id),{org,method:'PATCH',body}),
  action:(org,id,action,body)=>{if(!['disable','enable','remove','resend-invitation','password-reset'].includes(action))throw new Error('Invalid member action.');return call(member(id)+'/'+action,{org,method:'POST',body});},
  invitations:signal=>call(base()+'/invitations',{signal}),
  decision:(id,action,version)=>{if(!['accept','decline'].includes(action))throw new Error('Invalid invitation action.');return call(base()+'/invitations/'+seg(id)+'/'+action,{method:'POST',body:{expected_version:version}});},
  adminList:(query,signal)=>call(queryPath(adminBase(),query),{signal}),
  adminDetail:(id,signal)=>call(adminBase()+'/'+seg(id),{signal}),
  adminSection:(id,section,query,signal)=>{if(!['workspaces','members','audit'].includes(section))throw new Error('Invalid section');return call(queryPath(adminBase()+'/'+seg(id)+'/'+section,query),{signal});},
  adminMemberStatus:(id,memberId,body)=>call(adminBase()+'/'+seg(id)+'/members/'+seg(memberId)+'/status',{method:'PATCH',body}),
};