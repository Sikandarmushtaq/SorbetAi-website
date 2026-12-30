import {useCallback} from 'react';
import {useAuth} from '../../../context/AuthContext';
// Render only documented manifest modules. Campaigns are a later release; use the live permission.
const modules={'':'dashboard',chats:'chats',customers:'campaigns',campaigns:'campaigns',templates:'templates',orders:'orders',products:'products',services:'services',brain:'ai_brain',requests:'requests','change-requests':'requests',appointments:'appointments','ai-usage':'ai_usage',channels:'channels',whatsapp:'channels','website-chat':'channels','facebook-instagram':'channels',support:'support',referrals:'referrals',suggestions:'suggestions',notifications:'notifications',announcements:'notifications'};
export function useAccessNavigation(){
  const {user}=useAuth();
  const a=user?.current_workspace?.access_manifest;
  return useCallback(id=>{
    if(!a?.can_access)return false;
    if(id==='social-comments')return a.permissions.includes('social:read') || a.modules.includes('social') || a.modules.includes('social_comments');
    if(id==='advertising')return a.modules.includes('advertising');
    if(id==='ad-connections')return a.features?.advertising_restricted_management === true && !a.modules.includes('advertising');
    if(id==='profile'||id==='settings/notifications')return true;
    if(id==='customers'||id==='campaigns')return a.permissions.includes('campaigns:manage');
    const module=modules[id];
    return Boolean(module&&a.modules.includes(module));
  },[a]);
}
export function dashboardSection(path){const value=path.replace(/^\/dashboard\/?/,'');return value.startsWith('settings/notifications')?'settings/notifications':value.split('/')[0];}