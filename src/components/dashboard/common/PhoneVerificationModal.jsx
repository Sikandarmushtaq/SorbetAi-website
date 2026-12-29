import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Modal } from './DashboardUI';
import { useOptionalDashboardToast } from './DashboardToastProvider';
import { phoneVerificationApi as api } from '../../../services/phoneVerification.api';

const recoverable = ['number_mismatch', 'number_hidden', 'text_changed'];
const messages = {
  number_mismatch: 'Wrong sender — send the message from the number shown, or change the number and try again.',
  number_hidden: 'Your WhatsApp username hides your number, so we cannot check it automatically. You can request manual verification below.',
  text_changed: 'Message was edited — send the message in WhatsApp without changing the text.',
  phone_taken: 'Another account uses this number. Contact support.',
};

function formatCountdown(expiresAt, now) {
  if (!expiresAt) return '';
  const remaining = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000));
  if (remaining <= 0) return 'Expired';
  const mins = Math.floor(remaining / 60);
  const secs = remaining % 60;
  return mins > 0 ? `${mins}m ${String(secs).padStart(2, '0')}s` : `${secs}s`;
}

export function PhoneVerificationFlow({
  savedPhone,
  onVerified,
  onErrorChange,
  renderFooter,
}) {
  const toast = useOptionalDashboardToast();
  const terminalNotices = useRef(new Set());
  const [phone, setPhone] = useState(savedPhone || '');
  const [challenge, setChallenge] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now());

  // Manual verification assist state (shown only after a technical WhatsApp failure)
  const [assistOpen, setAssistOpen] = useState(false);
  const [assistReason, setAssistReason] = useState('');
  const [assistNote, setAssistNote] = useState('');
  const [assistBusy, setAssistBusy] = useState(false);
  const [assistSubmitted, setAssistSubmitted] = useState(null);

  const lock = useRef(false);
  const assistLock = useRef(false);
  const callback = useRef(onVerified);
  const startController = useRef(null);
  callback.current = onVerified;

  useEffect(() => {
    onErrorChange?.(error);
  }, [error, onErrorChange]);

  useEffect(() => {
    const controller = new AbortController();
    startController.current = controller;
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const wait = Math.max(0, Math.ceil((until - now) / 1000));
  const challengeId = challenge?.challenge_id;
  const status = challenge?.status;
  const reason = challenge?.failure_reason;
  const polling = status === 'pending' || (status === 'failed' && recoverable.includes(reason));

  // Manual verification fallback is offered only after a WhatsApp attempt fails technically
  const canRequestAssist = Boolean(
    challengeId &&
      ((status === 'failed' && reason !== 'phone_taken') || status === 'expired'),
  );

  useEffect(() => {
    if (!challengeId || !polling) return;
    const abort = new AbortController();
    let timer;
    let pollFailure = false;
    const poll = async () => {
      try {
        const value = await api.status(challengeId, abort.signal);
        if (abort.signal.aborted) return;
        setChallenge((old) => (old?.challenge_id === challengeId ? { ...old, ...value } : old));
        setError('');
        pollFailure = false;
        if (value.status === 'verified') {
          try {
            await callback.current();
          } catch (e) {
            const message = 'Number verified. Refresh your account: ' + e.message;
            setError(message);
            toast?.warning('Verification refresh needed', message);
          }
          return;
        }
        if (value.status !== 'pending') {
          const key = `${challengeId}:${value.status}:${value.failure_reason || ''}`;
          if (!terminalNotices.current.has(key)) {
            terminalNotices.current.add(key);
            const message =
              messages[value.failure_reason] ||
              (value.status === 'expired'
                ? 'Code expired. Get a new code.'
                : value.status === 'cancelled'
                  ? 'Verification cancelled.'
                  : 'Verification failed.');
            if (value.status === 'failed') toast?.error('Phone verification failed', message);
            else toast?.warning('Phone verification', message);
          }
        }
        if (value.status !== 'pending' && !(value.status === 'failed' && recoverable.includes(value.failure_reason))) {
          return;
        }
      } catch (e) {
        if (!abort.signal.aborted) {
          setError(e.message);
          if (!pollFailure) {
            pollFailure = true;
            toast?.warning('Unable to check verification status', e.message);
          }
        }
      }
      if (!abort.signal.aborted) timer = setTimeout(poll, 3000);
    };
    timer = setTimeout(poll, 3000);
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [challengeId, polling, toast]);

  async function start() {
    if (lock.current || wait) return;
    const number = phone.trim().replace(/[\s()-]/g, '');
    if (number && !/^\+[1-9]\d{6,14}$/.test(number)) {
      setError('Enter an international phone number with country code.');
      return;
    }
    if (!number && !savedPhone) {
      setError('Enter an international phone number with country code.');
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    const controller = startController.current;
    if (!controller || controller.signal.aborted) {
      lock.current = false;
      setBusy(false);
      return;
    }
    try {
      const data = await api.start(
        number && number !== savedPhone ? number : undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const url = new URL(data.whatsapp_url);
      if (url.protocol !== 'https:' || url.hostname !== 'wa.me' || !data.challenge_id) {
        throw new Error('Invalid WhatsApp verification response.');
      }
      setChallenge(data);
      setAssistOpen(false);
      setAssistSubmitted(null);
      toast?.success(
        'Verification code generated',
        'Open WhatsApp or scan the QR code to continue.',
      );
      setUntil(Date.now() + Number(data.resend_after || 60) * 1000);
      setNow(Date.now());
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(e.message);
        toast?.error('Unable to start phone verification', e.message);
        if (e.status === 429) setUntil(Date.now() + (e.retryAfter || 60) * 1000);
      }
    } finally {
      lock.current = false;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function submitAssist(event) {
    event.preventDefault();
    if (assistLock.current) return;
    const trimmedReason = assistReason.trim();
    const trimmedNote = assistNote.trim();
    if (trimmedReason.length < 10 || trimmedReason.length > 500) {
      setError('Please describe the issue in 10 to 500 characters.');
      return;
    }
    if (trimmedNote.length > 2000) {
      setError('Additional note must be 2000 characters or fewer.');
      return;
    }
    assistLock.current = true;
    setAssistBusy(true);
    setError('');
    try {
      const result = await api.assist({
        reason: trimmedReason,
        note: trimmedNote || undefined,
        challenge_id: challengeId || undefined,
      });
      setAssistSubmitted(result);
      setAssistOpen(false);
      toast?.success(
        'Manual verification requested',
        'Our team will review and verify your number shortly.',
      );
    } catch (e) {
      setError(e.message);
      toast?.error('Unable to submit manual request', e.message);
    } finally {
      assistLock.current = false;
      setAssistBusy(false);
    }
  }

  const startButton =
    status !== 'verified' ? (
      <button
        type="button"
        className="dp-primary-button"
        disabled={busy || wait > 0}
        onClick={start}
      >
        {busy
          ? 'Requesting…'
          : wait
            ? `New code in ${wait}s`
            : challenge
              ? 'Get new code'
              : 'Start verification'}
      </button>
    ) : null;

  const countdown = formatCountdown(challenge?.expires_at, now);

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {!onErrorChange && error && (
        <p role="alert" style={{ color: '#a53f31', margin: 0, fontWeight: 600 }}>
          {error}
        </p>
      )}

      <label style={{ display: 'grid', gap: 6 }}>
        <span>Phone number</span>
        <input
          type="tel"
          autoComplete="tel"
          value={phone}
          disabled={busy}
          placeholder="+923001234567"
          onChange={(e) => {
            setPhone(e.target.value);
            setChallenge(null);
            setAssistOpen(false);
          }}
        />
      </label>

      {challenge && (
        <div style={{ display: 'grid', gap: 12 }}>
          <p style={{ margin: 0 }}>
            <strong>{challenge.masked_phone}</strong> · {status}
          </p>

          {polling && (
            <>
              <p style={{ margin: 0 }}>
                Press Send in WhatsApp and do not change the text.
              </p>
              <a
                className="dp-primary-button"
                href={challenge.whatsapp_url}
                target="_blank"
                rel="noopener noreferrer"
                style={{ textAlign: 'center', textDecoration: 'none' }}
              >
                Open WhatsApp
              </a>
              <div
                style={{
                  background: '#fff',
                  padding: 12,
                  width: 'fit-content',
                  margin: '0 auto',
                  borderRadius: 12,
                }}
              >
                <QRCodeSVG value={challenge.whatsapp_url} size={184} />
              </div>
              {countdown && (
                <p style={{ margin: 0, fontSize: 13 }}>
                  Expires in: <strong>{countdown}</strong>
                </p>
              )}
            </>
          )}

          {reason && (
            <p role="alert" style={{ margin: 0, color: '#a53f31' }}>
              {messages[reason] || 'Verification failed.'}
            </p>
          )}
          {status === 'expired' && (
            <p style={{ margin: 0 }}>Code expired. Get a new code.</p>
          )}
          {status === 'cancelled' && (
            <p style={{ margin: 0 }}>
              This code was replaced or the login ended. Get a new code.
            </p>
          )}
          {status === 'verified' && (
            <p style={{ margin: 0, color: '#286a43', fontWeight: 600 }}>
              Phone number verified.
            </p>
          )}
        </div>
      )}

      {canRequestAssist && !assistSubmitted && (
        <div style={{ display: 'grid', gap: 10, paddingTop: 6, borderTop: '1px solid rgba(16, 55, 42, 0.12)' }}>
          {!assistOpen ? (
            <button
              type="button"
              className="dp-secondary-button"
              onClick={() => setAssistOpen(true)}
            >
              Request manual verification
            </button>
          ) : (
            <form onSubmit={submitAssist} style={{ display: 'grid', gap: 10 }}>
              <strong style={{ fontSize: 14 }}>Request manual verification</strong>
              <label style={{ display: 'grid', gap: 4 }}>
                <span>What happened? (10–500 characters)</span>
                <textarea
                  rows={3}
                  minLength={10}
                  maxLength={500}
                  required
                  disabled={assistBusy}
                  value={assistReason}
                  placeholder="Example: WhatsApp message sent but status stays number_hidden."
                  onChange={(e) => setAssistReason(e.target.value)}
                />
                <small>{assistReason.trim().length}/500</small>
              </label>
              <label style={{ display: 'grid', gap: 4 }}>
                <span>Additional note (optional)</span>
                <textarea
                  rows={2}
                  maxLength={2000}
                  disabled={assistBusy}
                  value={assistNote}
                  placeholder="Optional extra detail for our team"
                  onChange={(e) => setAssistNote(e.target.value)}
                />
              </label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="dp-secondary-button"
                  disabled={assistBusy}
                  onClick={() => setAssistOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="dp-primary-button"
                  disabled={assistBusy || assistReason.trim().length < 10}
                >
                  {assistBusy ? 'Submitting…' : 'Submit request'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {assistSubmitted && (
        <div
          role="status"
          style={{
            padding: 12,
            borderRadius: 12,
            background: '#dcebd9',
            color: '#286a43',
          }}
        >
          We received your request. Our team will verify your number and you’ll be
          able to continue once it’s approved.
        </div>
      )}

      {renderFooter ? renderFooter(startButton) : startButton}
    </div>
  );
}

export default function PhoneVerificationModal({ savedPhone, onClose, onVerified }) {
  const [error, setError] = useState('');

  return (
    <Modal
      title="Verify phone via WhatsApp"
      onClose={onClose}
      error={error}
      footer={
        <button type="button" className="dp-secondary-button" onClick={onClose}>
          Close
        </button>
      }
    >
      <PhoneVerificationFlow
        savedPhone={savedPhone}
        onVerified={onVerified}
        onErrorChange={setError}
        renderFooter={(btn) => (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>{btn}</div>
        )}
      />
    </Modal>
  );
}
