import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { isPlatformSuperadmin } from '../../services/auth.api';
import { adminApi } from '../../services/admin/adminApi';
import { adminBusinessApi } from '../../services/admin/adminBusinessApi';
import { isAdminPreviewEnabled } from '../../services/admin/adminPreviewData';
import { errorText } from '../../services/profileIdentity.api';
import { Modal } from '../dashboard/common/DashboardUI';
import { useAdminToast } from './AdminToastProvider';
import DeletionReauthNotice from '../shared/DeletionReauthNotice';
import '../../Pages/admin/AdminDeletionRequestsPage.css';

const active = ['pending_verification','pending_review','approved','processing'];
const terminal = ['completed','failed','rejected'];

export default function AdminDirectDeleteButton({ target, onRefresh }) {
  const { user } = useAuth();
  const toast = useAdminToast();
  const id = target?.id ?? target?.user_id;
  const name = target?.full_name || [target?.first_name,target?.last_name].filter(Boolean).join(' ') || target?.name || 'Registered user';
  const [open,setOpen] = useState(false);
  const [reason,setReason] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [reauth,setReauth] = useState(false);
  const [operation,setOperation] = useState(null);
  const [trackingError,setTrackingError] = useState('');
  const lock = useRef(false), retry = useRef(null);
  const protectedUser = !user?.id || !id || String(id) === String(user.id) || isPlatformSuperadmin(target) || target?.is_platform_admin === true || String(target?.role || '').toLowerCase() === 'platform_admin';
  const serverActive = active.includes(target?.deletion_status);
  const terminalStatus = terminal.includes(operation?.status);
  const mayDelete = !isAdminPreviewEnabled && isPlatformSuperadmin(user) && !protectedUser && adminApi.isConfigured('users');
  const operationId = operation?.operation_id;
  useEffect(() => {
    if (!open || !operationId || terminalStatus) return;
    let disposed = false;
    const controller = new AbortController();
    let running = false;
    const poll = async () => {
      if (running || document.visibilityState !== 'visible') return;
      running = true;
      try {
        // The addendum creates a DeletionRequest. The operation ID may be its ID;
        // verify the returned record belongs to the selected account before using it.
        const detail = await adminBusinessApi.request('deletionRequests', { segments:[operationId], signal:controller.signal });
        if (detail?.id !== operationId || String(detail?.user?.id ?? detail?.user_id) !== String(id) || ![...active,...terminal].includes(detail.status)) throw new Error('The server did not return a matching deletion record.');
        if (disposed) return;
        setOperation(old => old?.operation_id === operationId ? { ...old, status:detail.status } : old);
        setTrackingError('');
        if (detail.status === 'completed') toast.success('Account deletion completed','The backend confirmed completion.');
        if (detail.status === 'failed') toast.error('Account deletion failed','Review the execution status in Deletion Requests.');
      } catch (err) {
        if (!disposed) setTrackingError('Automatic operation tracking is unavailable. Check Account Deletion Requests for the server-reported status.');
      } finally { running = false; }
    };
    poll();
    const timer = setInterval(poll,10000);
    return () => { disposed=true; controller.abort(); clearInterval(timer); };
  },[open,operationId,terminalStatus,id,toast]);
  const show = () => { setOpen(true); setReason(''); setError(''); setReauth(false); setTrackingError(''); };
  const close = () => {
    if (lock.current) return;
    setOpen(false);
    if (operation) onRefresh?.();
  };
  const submit = async () => {
    if (lock.current || operation || !mayDelete || serverActive || reauth) return;
    const value = reason.trim();
    if (value.length < 5 || value.length > 1000) { setError('Deletion reason must contain 5–1000 characters.'); return; }
    const signature = JSON.stringify([id,value]);
    if (retry.current?.signature !== signature) retry.current = { signature,key:crypto.randomUUID() };
    lock.current=true; setBusy(true); setError('');
    const toastId = toast.loading('Submitting deletion','Waiting for backend confirmation…');
    try {
      const result = await adminApi.deleteUser(id,{reason:value,idempotency_key:retry.current.key});
      if (!result?.operation_id || String(result.user_id) !== String(id) || result.source !== 'admin_direct' || result.status !== 'approved') throw new Error('The server did not confirm the expected deletion operation. Check Deletion Requests before retrying.');
      setOperation(result); setReason('');
      toast.success('Deletion initiated','The request is queued. The account is not yet confirmed deleted.');
    } catch (err) {
      setReauth(err.code === 'AUTH_401_REAUTH_REQUIRED');
      setError(errorText(err)); toast.error('Deletion not confirmed',errorText(err));
    } finally { lock.current=false; setBusy(false); toast.dismiss(toastId); }
  };
  if (!mayDelete) return null;
  return <>
    <button type="button" className="bb-admin-btn bb-admin-btn-light bb-direct-delete-action" disabled={serverActive && !operation} onClick={show}><Trash2 size={15}/> {operation ? 'View deletion status' : serverActive ? 'Deletion requested' : 'Delete user'}</button>
    {open && <Modal title={operation ? 'Account deletion status' : 'Permanently delete user?'} description={operation ? 'Track the actual backend execution status.' : 'This action cannot be undone after deletion completes.'} onClose={close} error={error} footer={<>
      <button type="button" className="bb-admin-btn bb-admin-btn-light" disabled={busy} onClick={close}>{operation ? 'Close' : 'Cancel'}</button>
      {!operation && <button type="button" className="bb-admin-btn bb-admin-btn-primary" disabled={busy || reauth || reason.trim().length < 5 || reason.trim().length > 1000} onClick={submit}>{busy ? 'Submitting…' : 'Delete user'}</button>}
    </>}>
      <div className="bb-direct-delete">
        {!operation && <><div className="bb-deletion-person-card"><small>Account to delete</small><strong>{name}</strong><span>{target?.email || 'Email not reported'}</span></div>
          <label className="bb-own-field">Reason for deletion (required)<textarea value={reason} onChange={e=>{setReason(e.target.value);setError('');}} maxLength={1000} disabled={busy || reauth} placeholder="Enter the reason for deleting this account…"/></label>
          <small>{reason.trim().length}/1000 · This reason is recorded in the administrator audit history.</small>
          {reauth && <DeletionReauthNotice/>}
        </>}
        {operation && <><p className="bb-deletion-info"><strong>Status:</strong> {operation.status.replaceAll('_',' ')}</p><p>{operation.status === 'completed' ? 'The backend confirmed account deletion.' : operation.status === 'failed' ? 'The deletion could not be completed.' : operation.status === 'rejected' ? 'The operation was rejected.' : 'The account is queued or processing. Do not submit another deletion.'}</p>{trackingError && <p role="status">{trackingError}</p>}<Link to="/admin/deletion-requests" onClick={close}>Open Account Deletion Requests</Link></>}
      </div>
    </Modal>}
  </>;
}