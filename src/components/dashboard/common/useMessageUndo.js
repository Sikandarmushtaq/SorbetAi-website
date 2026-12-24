
import { useCallback, useEffect, useRef, useState } from 'react';

const SAFETY_MS = 500;
const monotonicNow = () => performance.now();
export const DELETE_FOR_ME_CONFIRMATION = "Delete this message for you? Your team and the customer will still see it. This can't be undone.";
export const undoFailure = error => {
  if (Number(error?.status) === 404 || error?.code === 'CONVERSATION_404') return 'gone';
  if (Number(error?.status) === 403 || error?.code === 'AUTH_403') return 'forbidden';
  if (error?.code === 'CONVERSATION_409_STATE' && error?.errors?.[0]?.message === 'undo_expired') return 'expired';
  return null;
};
export function remainingUndoSeconds(entry, now) {
  if (!entry?.local || entry.hidden || now >= entry.end - SAFETY_MS) return 0;
  return Math.max(0, Math.ceil((entry.end - now) / 1000));
}

// Backend undo_until is a presence marker, never compared to the device wall clock.
// Local send acknowledgements start an exact monotonic countdown. History entries
// are observed for reconciliation, but do not get a fresh sender countdown.
export default function useMessageUndo({ messages, seconds, active, userId, canReply, busy, fetchMessage, onRemove, onUpdate }) {
  const entries = useRef(new Map());
  const latest = useRef({});
  latest.current = { messages, seconds, active, userId, canReply, busy, fetchMessage, onRemove, onUpdate };
  const [clock, setClock] = useState(monotonicNow);
  const register = useCallback((message, duration) => {
    if (!message?.id || !message.undo_until || message.role !== 'agent' || !(duration > 0)) return;
    // Idempotent response replays must never extend an existing countdown.
    if (entries.current.has(message.id)) return;
    const now = monotonicNow();
    entries.current.set(message.id, { seq: message.seq, end: now + duration * 1000, due: now + duration * 1000, local: true });
    setClock(now);
  }, []);
  const hide = useCallback(id => {
    const entry = entries.current.get(id);
    if (entry) { entry.hidden = true; entry.due = Math.min(entry.due, monotonicNow()); }
    setClock(monotonicNow());
  }, []);
  const finish = useCallback(id => {
    const entry = entries.current.get(id);
    if (entry) { entry.hidden = true; entry.done = true; }
    setClock(monotonicNow());
  }, []);
  useEffect(() => {
    const now = monotonicNow();
    for (const message of messages) {
      if (message.role !== 'agent' || !message.undo_until || !Number.isInteger(Number(message.seq))) continue;
      if (!entries.current.has(message.id)) {
        entries.current.set(message.id, { seq: Number(message.seq), end: now + seconds * 1000, due: now + seconds * 1000, local: false });
      }
    }
    for (const [id, entry] of entries.current) {
      const message = messages.find(item => item.id === id);
      if (message && message.undo_until === null) { entry.hidden = true; entry.done = true; }
      if (!active && !entry.done) { entry.hidden = true; entry.due = Math.min(entry.due, now); }
    }
  }, [messages, seconds, active]);

  useEffect(() => {
    let mounted = true;
    const controller = new AbortController();
    const tracked = entries.current;
    const tick = async () => {
      if (!mounted) return;
      const now = monotonicNow();
      const state = latest.current;
      const due = [...tracked].filter(([, e]) => !e.done && !e.checking && e.due <= now);
      let repaint = false;
      for (const entry of tracked.values()) {
        if (entry.local && !entry.hidden) {
          repaint = true;
          if (now >= entry.end - SAFETY_MS) entry.hidden = true;
        }
      }
      if (repaint) setClock(now);
      if (state.busy) return;
      // Bounded per tick; exact one-row query avoids false deletion when many
      // messages follow the canceled sequence. Network failures never delete.
      for (const [id, entry] of due.slice(0, 3)) {
        if (!mounted || latest.current.busy || entry.done || entry.checking) continue;
        entry.checking = true;
        try {
          const page = await latest.current.fetchMessage(Number(entry.seq) - 1, controller.signal);
          if (!mounted || controller.signal.aborted || entry.done) continue;
          if (!Array.isArray(page?.items)) throw new Error('Invalid message history response.');
          const found = page.items.find(item => item.id === id);
          if (!found) {
            entry.done = true;
            entry.hidden = true;
            latest.current.onRemove(id);
          } else {
            latest.current.onUpdate(found);
            if (found.undo_until === null) { entry.done = true; entry.hidden = true; }
            else entry.due = monotonicNow() + 1500;
          }
        } catch {
          entry.due = monotonicNow() + 4000;
        } finally { entry.checking = false; }
      }
    };
    const interval = setInterval(tick, 250);
    return () => { mounted = false; controller.abort(); clearInterval(interval); };
  }, []);
  const countdown = message => {
    if (!active || !canReply || !(seconds > 0) || !message?.undo_until || message.role !== 'agent' ||
      !userId || String(message.sender_user_id) !== String(userId)) return 0;
    return remainingUndoSeconds(entries.current.get(message.id), clock);
  };
  const canUndoNow = message => {
    const state = latest.current;
    return Boolean(state.active && state.canReply && state.seconds > 0 && message?.undo_until &&
      message.role === 'agent' && state.userId && String(message.sender_user_id) === String(state.userId) &&
      remainingUndoSeconds(entries.current.get(message.id), monotonicNow()));
  };
  return { register, hide, finish, countdown, canUndoNow };
}