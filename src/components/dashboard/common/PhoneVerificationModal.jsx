import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Modal } from './DashboardUI';
import { useOptionalDashboardToast } from './DashboardToastProvider';
import { phoneVerificationApi as api } from '../../../services/phoneVerification.api';

const recoverable = ['number_mismatch','number_hidden','text_changed'];
const messages = {
  number_mismatch: 'Send the message from the number shown, or change the number.',
  number_hidden: 'Your WhatsApp username hides your number. Contact support.',
  text_changed: 'Send the message without changing the text.',
  phone_taken: 'Another account uses this number. Contact support.',
};
export default function PhoneVerificationModal({ savedPhone, onClose, onVerified }) {
  const toast = useOptionalDashboardToast();
  const terminalNotices = useRef(new Set());
  const [phone, setPhone] = useState(savedPhone || '');
  const [challenge, setChallenge] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const lock = useRef(false);
  const callback = useRef(onVerified);
  const startController = useRef(null);
  callback.current = onVerified;
  useEffect(() => {
    const controller = new AbortController();
    startController.current = controller;
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const wait = Math.max(0, Math.ceil((until - now)/1000));
  const challengeId = challenge?.challenge_id;
  const status = challenge?.status;
  const reason = challenge?.failure_reason;
  const polling = status === 'pending' || (status === 'failed' && recoverable.includes(reason));
  useEffect(() => {
    if (!challengeId || !polling) return;
    const abort = new AbortController();
    let timer;
    let pollFailure = false;
    const poll = async () => {
      try {
        const value = await api.status(challengeId, abort.signal);
        if (abort.signal.aborted) return;
        setChallenge(old => old?.challenge_id === challengeId ? { ...old, ...value } : old);
        setError('');
        pollFailure = false;
        if (value.status === 'verified') {
          try { await callback.current(); } catch (e) { const message = 'Number verified. Refresh your account: '+e.message; setError(message); toast?.warning(message); }
          return;
        }
        if (value.status !== 'pending') {
          const key = `${challengeId}:${value.status}:${value.failure_reason || ''}`;
          if (!terminalNotices.current.has(key)) {
            terminalNotices.current.add(key);
            const message = messages[value.failure_reason] || (value.status === 'expired' ? 'Code expired. Get a new code.' : value.status === 'cancelled' ? 'Verification cancelled.' : 'Verification failed.');
            if (value.status === 'failed') toast?.error('Phone verification failed', message);
            else toast?.warning('Phone verification', message);
          }
        }
        if (value.status !== 'pending' && !(value.status === 'failed' && recoverable.includes(value.failure_reason))) return;
      } catch (e) { if (!abort.signal.aborted) { setError(e.message); if (!pollFailure) { pollFailure = true; toast?.warning("Unable to check verification status", e.message); } } }
      if (!abort.signal.aborted) timer = setTimeout(poll, 3000);
    };
    timer = setTimeout(poll, 3000);
    return () => { abort.abort(); clearTimeout(timer); };
  }, [challengeId, polling, toast]);
  async function start() {
    if (lock.current || wait) return;
    const number = phone.trim().replace(/[\s()-]/g,'');
    if (number && !/^\+[1-9]\d{6,14}$/.test(number)) { setError('Enter an international phone number with country code.'); return; }
    lock.current = true; setBusy(true); setError('');
    const controller = startController.current;
    if (!controller || controller.signal.aborted) { lock.current = false; setBusy(false); return; }
    try {
      const data = await api.start(number && number !== savedPhone ? number : undefined, controller.signal);
      if (controller.signal.aborted) return;
      const url = new URL(data.whatsapp_url);
      if (url.protocol !== 'https:' || url.hostname !== 'wa.me' || !data.challenge_id) throw new Error('Invalid WhatsApp verification response.');
      setChallenge(data);
      toast?.success('Verification code generated', 'Open WhatsApp or scan the QR code to continue.');
      setUntil(Date.now() + Number(data.resend_after || 60)*1000);
      setNow(Date.now());
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(e.message);
        toast?.error('Unable to start phone verification', e.message);
        if (e.status === 429) setUntil(Date.now() + (e.retryAfter || 60)*1000);
      }
    } finally { lock.current = false; if (!controller.signal.aborted) setBusy(false); }
  }
  return <Modal title="Verify phone via WhatsApp" onClose={onClose} error={error} footer={<>
    <button className="dp-secondary-button" onClick={onClose}>Close</button>
    {status !== 'verified' && <button className="dp-primary-button" disabled={busy || wait > 0} onClick={start}>{busy ? 'Requesting…' : wait ? 'New code in '+wait+'s' : challenge ? 'Get new code' : 'Start verification'}</button>}
  </>}>
    <label>Phone number <input type="tel" autoComplete="tel" value={phone} disabled={busy} placeholder="+923001234567" onChange={e => { setPhone(e.target.value); setChallenge(null); }}/></label>
    {challenge && <div style={{display:'grid',gap:12,marginTop:16}}>
      <p>{challenge.masked_phone} · {status}</p>
      {polling && <><p>Press Send in WhatsApp and do not change the text.</p>
        <a className="dp-primary-button" href={challenge.whatsapp_url} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>
        <div style={{background:'#fff',padding:12,width:'fit-content',margin:'0 auto'}}><QRCodeSVG value={challenge.whatsapp_url} size={184}/></div>
        <p>Expires at {new Date(challenge.expires_at).toLocaleTimeString()}</p></>}
      {reason && <p role="alert">{messages[reason] || 'Verification failed.'}</p>}
      {status === 'expired' && <p>Code expired. Get a new code.</p>}
      {status === 'cancelled' && <p>This code was replaced or the login ended.</p>}
      {status === 'verified' && <p>Phone number verified.</p>}
    </div>}
    <p>Without WhatsApp? <a href="/dashboard/support">Contact support</a>.</p>
  </Modal>;
}
