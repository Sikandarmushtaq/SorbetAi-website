import {apiRequest} from './apiClient';
import {requiredApiPath} from './apiConfig';
let challenge=null;
export function setTeamChallenge(data){challenge=data?.activation_token?{token:data.activation_token,expires:Date.now()+Number(data.expires_in||600)*1000}:null;}
export function getTeamChallenge(){return challenge&&challenge.expires>Date.now()?challenge.token:null;}
export function clearTeamChallenge(){challenge=null;}
export function completeTeamActivation(token,body){
 return apiRequest(requiredApiPath(process.env.REACT_APP_API_TEAM_ACTIVATION_PATH,'REACT_APP_API_TEAM_ACTIVATION_PATH'),{method:'POST',body,headers:{Authorization:'Bearer '+token},requireSuccess:true,preserveSessionOnFailure:true});
}