import { useCallback, useEffect, useRef, useState } from 'react';
import { readTarget } from './inboxReadReceipt';

// The thread is keyed by conversation ID by both inboxes. No Meta API calls.
export default function useInboxReadReceipt({
  messages, enabled, scrollRef, canRead, sendRead, onRead, reloadHistory, onAccessError,
}) {
  const latest = useRef(null);
  latest.current = { messages, enabled, scrollRef, canRead, sendRead, onRead, reloadHistory, onAccessError };
  const progress = useRef({ opened: false, inboundSeq: 0, throughSeq: 0 });
  const running = useRef(false);
  const epoch = useRef(0);
  const active = useRef(false);
  const denied = useRef(false);
  const conflict = useRef(null);
  const [readDenied, setReadDenied] = useState(false);
  const [revision, setRevision] = useState(0);

  const markVisibleRead = useCallback(async () => {
    const config = latest.current;
    const node = config.scrollRef.current;
    if (!active.current || running.current || denied.current || !config.enabled || !config.canRead()
        || document.visibilityState !== 'visible' || !node || node.clientHeight <= 0
        || node.scrollHeight - node.scrollTop - node.clientHeight > 60) return;
    const target = readTarget(config.messages, progress.current);
    if (!target || conflict.current?.blockedSeq === target.throughSeq) return;
    const ownEpoch = epoch.current;
    const valid = () => active.current && epoch.current === ownEpoch;
    running.current = true;
    let reconcile = false;
    try {
      const result = await config.sendRead(target.throughSeq);
      if (!valid() || !result) return;
      config.onRead(result);
      progress.current = { opened: true, inboundSeq: target.inboundSeq, throughSeq: target.throughSeq };
      conflict.current = null;
      reconcile = true; // A later inbound may have arrived during the request.
    } catch (error) {
      if (!valid()) return;
      if (Number(error?.status) === 403) {
        denied.current = true;
        setReadDenied(true); // Keep the thread readable.
      } else if (error?.code === 'CONVERSATION_409_STATE') {
        if (conflict.current?.retried) {
          conflict.current = { retried: false, blockedSeq: target.throughSeq };
        } else {
          // Replace stale history before retrying; never retry a stale sequence blindly.
          conflict.current = { retried: true, blockedSeq: null };
          try {
            reconcile = (await config.reloadHistory()) !== false;
            if (valid() && reconcile) progress.current = { opened: false, inboundSeq: 0, throughSeq: 0 };
          } catch (reloadError) {
            if (valid()) config.onAccessError?.(reloadError, true);
          }
          if (!reconcile) conflict.current = { retried: false, blockedSeq: target.throughSeq };
        }
      } else {
        // Do not resend an unsuccessful read on every scroll or poll. A new
        // sequence or reopening the thread permits another attempt.
        conflict.current = { retried: false, blockedSeq: target.throughSeq };
        config.onAccessError?.(error);
      }
    } finally {
      if (valid()) {
        running.current = false;
        if (reconcile) setRevision(value => value + 1);
      }
    }
  }, []);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; epoch.current += 1; running.current = false; };
  }, []);
  // The existing thread's layout effect places the latest messages in view
  // before this effect runs.
  useEffect(() => { markVisibleRead(); }, [messages, enabled, revision, markVisibleRead]);
  useEffect(() => {
    const onVisible = () => markVisibleRead();
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [markVisibleRead]);

  return { markVisibleRead, readDenied };
}
