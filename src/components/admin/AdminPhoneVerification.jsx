import { useRef, useState } from 'react';
import { ShieldCheck, Phone } from 'lucide-react';
import { Modal } from '../dashboard/common/DashboardUI';
import { phoneVerificationApi } from '../../services/phoneVerification.api';
import { useAdminToast } from './AdminToastProvider';
import './AdminWorkspaceManager.css';

export default function AdminPhoneVerification({ user, userId, onRefresh }) {
  const toast = useAdminToast();
  const [open,setOpen] = useState(false);
  const [phone,setPhone] = useState('');
  const [reason,setReason] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const lock = useRef(false);
  const valid = /^\+[1-9]\d{6,14}$/.test(phone.trim()) && reason.trim().length >= 5 && reason.trim().length <= 500;
  async function submit() {
    if (!valid || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      await toast.track(()=>phoneVerificationApi.adminVerify(userId,{ phone:phone.trim(), reason:reason.trim() }),{loading:'Verifying phone…',success:'Phone verified successfully',error:'Phone verification failed'});
      setOpen(false); onRefresh();
    } catch(e) { setError(e.message); }
    finally { lock.current = false; setBusy(false); }
  }
  if (user?.is_superadmin === true || user?.role === 'superadmin' || user?.status === 'deleted') return null;
  const verified = user?.phone_verified === true;
  return <><div className="bb-admin-phone-card">
    <div><strong>Phone verification</strong><small>{user?.phone || 'No phone number saved'}</small><span className={'bb-wm-badge '+(verified?'is-on':'is-off')}>{verified?'Verified':user?.phone_verified===false?'Not verified':'Status unavailable'}</span></div>
    <button className="bb-admin-phone-button" onClick={() => {setPhone(user?.phone || '');setReason('');setError('');setOpen(true);}}><ShieldCheck size={17}/> {verified?'Verify another number':'Verify phone manually'}</button>
  </div>
    {open && <Modal className="bb-admin-phone-modal" title="Verify phone manually" description="Confirm how the number was checked. A different number replaces the saved number and notifies the user." error={error} onClose={() => !busy && setOpen(false)} footer={<><button className="dp-secondary-button" disabled={busy} onClick={() => setOpen(false)}>Cancel</button><button className="bb-wm-primary" disabled={busy || !valid} onClick={submit}>{busy?'Verifying…':'Confirm verification'}</button></>}>
      <div className="bb-phone-form"><div className="bb-wm-note"><Phone size={17}/> Only confirm a number you have independently checked.</div><label>Phone (international format)<input type="tel" placeholder="+923001234567" value={phone} disabled={busy} onChange={e => setPhone(e.target.value)}/></label>
      <label>Verification reason<textarea rows={3} value={reason} maxLength={500} disabled={busy} placeholder="Example: confirmed with the owner by phone." onChange={e => setReason(e.target.value)}/><small>{reason.trim().length}/500 · Minimum 5 characters</small></label></div>
    </Modal>}
  </>;
}
