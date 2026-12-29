import { useRef, useState } from 'react';
import { Modal } from '../dashboard/common/DashboardUI';
import { phoneVerificationApi } from '../../services/phoneVerification.api';

export default function AdminPhoneVerification({ user, userId, onRefresh }) {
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
      await phoneVerificationApi.adminVerify(userId,{ phone:phone.trim(), reason:reason.trim() });
      setOpen(false); onRefresh();
    } catch(e) { setError(e.message); }
    finally { lock.current = false; setBusy(false); }
  }
  if (user?.is_superadmin === true || user?.role === 'superadmin' || user?.status === 'deleted') return null;
  return <><button className="bb-admin-btn bb-admin-btn-light" onClick={() => {setPhone(user?.phone || '');setReason('');setError('');setOpen(true);}}>Verify phone manually</button>
    {open && <Modal title="Verify phone manually" description="Confirm how the number was checked. A different number replaces the saved number and notifies the user." error={error} onClose={() => !busy && setOpen(false)} footer={<><button className="dp-secondary-button" disabled={busy} onClick={() => setOpen(false)}>Cancel</button><button className="dp-primary-button" disabled={busy || !valid} onClick={submit}>Confirm verification</button></>}>
      <label>Phone (international format)<input type="tel" value={phone} disabled={busy} onChange={e => setPhone(e.target.value)}/></label>
      <label>Verification reason<textarea value={reason} maxLength={500} disabled={busy} onChange={e => setReason(e.target.value)}/></label>
    </Modal>}
  </>;
}
