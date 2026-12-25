import { apiRequest } from '../apiClient';
import { CURRENT_WORKSPACE_PATH, requiredApiPath } from '../apiConfig';

const segment = value => encodeURIComponent(value);
const path = (value, name) => requiredApiPath(value, name);
const bases = {
  templates: () => path(process.env.REACT_APP_API_TEMPLATES_PATH, 'REACT_APP_API_TEMPLATES_PATH'),
  campaigns: () => path(process.env.REACT_APP_API_CAMPAIGNS_PATH, 'REACT_APP_API_CAMPAIGNS_PATH'),
  contacts: () => path(process.env.REACT_APP_API_CUSTOMERS_PATH, 'REACT_APP_API_CUSTOMERS_PATH'),
  lists: () => path(process.env.REACT_APP_API_CONTACT_LISTS_PATH, 'REACT_APP_API_CONTACT_LISTS_PATH'),
};
export function queryPath(base, query = {}) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key,value]) => { if (value !== '' && value != null) params.set(key, String(value)); });
  return base + (params.size ? '?' + params.toString() : '');
}
function request(base, method = 'GET', body, key, signal) {
  return apiRequest(base, { method, body, signal, requireSuccess: true, ...(key ? {headers: {'Idempotency-Key': key}} : {}) });
}
const list = (name, query, signal) => request(queryPath(bases[name](), query), 'GET', undefined, undefined, signal);
const item = (name,id) => bases[name]() + '/' + segment(id);
export const campaignReleaseApi = {
  config: signal => request(bases.campaigns() + '/config', 'GET', undefined, undefined, signal),
  templates: (query, signal) => list('templates', query, signal),
  template: (id,signal) => request(item('templates',id),'GET',undefined,undefined,signal),
  sync: endpoint_id => request(bases.templates()+'/sync','POST',{endpoint_id}),
  createTemplate: (body,key) => request(bases.templates(),'POST',body,key),
  updateTemplate: (id,body) => request(item('templates',id),'PATCH',body),
  deleteTemplate: id => request(item('templates',id),'DELETE'),
  submitTemplate: (id,key) => request(item('templates',id)+'/submit','POST',undefined,key),
  uploadHeader: (id,file) => { const body = new FormData(); body.append('file',file); return request(item('templates',id)+'/header-file','PUT',body); },
  contacts: (query,signal) => list('contacts',query,signal),
  optIn: contact_ids => request(bases.contacts()+'/opt-in','POST',{contact_ids,consent_confirmed:true}),
  optOut: id => request(item('contacts',id)+'/opt-out','POST'),
  conversationOptOut: id => request(CURRENT_WORKSPACE_PATH+'/conversations/'+segment(id)+'/opt-out','POST'),
  lists: (query,signal) => list('lists',query,signal),
  renameList: (id,name) => request(item('lists',id),'PATCH',{name}),
  deleteList: id => request(item('lists',id),'DELETE'),
  importContacts: (body,key) => request(bases.lists()+'/imports','POST',body,key),
  importStatus: (id,signal) => request(item('lists','imports')+'/'+segment(id),'GET',undefined,undefined,signal),
  campaigns: (query,signal) => list('campaigns',query,signal),
  campaign: (id,signal) => request(item('campaigns',id),'GET',undefined,undefined,signal),
  createCampaign: (body,key) => request(bases.campaigns(),'POST',body,key),
  updateCampaign: (id,body) => request(item('campaigns',id),'PATCH',body),
  deleteCampaign: id => request(item('campaigns',id),'DELETE'),
  audience: (id,signal) => request(item('campaigns',id)+'/audience-summary','GET',undefined,undefined,signal),
  recipients: (id,query,signal) => request(queryPath(item('campaigns',id)+'/recipients',query),'GET',undefined,undefined,signal),
  test: (id,phone,key) => request(item('campaigns',id)+'/test-send','POST',{phone},key),
  launch: (id,body,key) => request(item('campaigns',id)+'/launch','POST',body,key),
  control: (id,action) => { if (!['pause','resume','cancel'].includes(action)) throw new Error('Invalid campaign action'); return request(item('campaigns',id)+'/'+action,'POST'); },
};