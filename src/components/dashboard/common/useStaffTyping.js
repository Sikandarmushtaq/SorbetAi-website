import { useCallback, useEffect, useRef } from 'react';

// One debounced, serialized heartbeat loop per open human-mode conversation.
// Never calls Meta directly. No typing requests are made while AI is active.
export default function useStaffTyping({ enabled, send, onRejected }) {
  const handlers = useRef({ change: () => {}, stop: () => {} });
  const rejectedCallback = useRef(onRejected);
  rejectedCallback.current = onRejected;

  useEffect(() => {
    if (!enabled) {
      handlers.current = { change: () => {}, stop: () => {} };
      return undefined;
    }

    let alive = true;
    let active = false;
    let sent = false;
    let rejected = false;
    let lastInput = 0;
    let backoffUntil = 0;
    let debounce;
    let heartbeat;
    let idle;
    let queue = Promise.resolve();

    function clearTimers() {
      clearTimeout(debounce);
      clearTimeout(idle);
      clearInterval(heartbeat);
      debounce = undefined;
      heartbeat = undefined;
      idle = undefined;
    }

    function submit(value) {
      queue = queue.then(async () => {
        if (value && (!alive || !active || rejected || Date.now() < backoffUntil)) return;
        if (!value && (rejected || !sent)) return;
        try {
          if (value) sent = true;
          else sent = false;
          await send(value);
        } catch (error) {
          const status = Number(error?.status);
          if (status === 429 || error?.code === 'RATE_LIMIT_429') {
            backoffUntil = Date.now() + 10000;
          } else if (status === 403 || status === 401 || status === 404 ||
            error?.code === 'CONVERSATION_409_NOT_SENDABLE' ||
            (status === 409 && error?.errors?.some(item => item?.message === 'control_ai_active'))) {
            rejected = true;
            active = false;
            clearTimers();
            if (alive) rejectedCallback.current?.(error);
          }
          // Best-effort typing: errors must not flood notifications.
        }
      });
    }

    function stop() {
      clearTimers();
      if (active) {
        active = false;
        // Queue false after any request already in flight.
        submit(false);
      }
    }

    function change(value) {
      if (!alive || rejected) return;
      if (!String(value || '').trim()) {
        stop();
        return;
      }

      lastInput = Date.now();
      clearTimeout(idle);
      idle = setTimeout(stop, 4000);
      if (active || debounce) return;

      debounce = setTimeout(() => {
        debounce = undefined;
        if (!alive || rejected || active || document.hidden) return;
        active = true;
        submit(true);
        heartbeat = setInterval(() => {
          if (document.hidden || Date.now() - lastInput >= 4000) stop();
          else submit(true);
        }, 3000);
      }, 300);
    }

    const onVisibility = () => { if (document.hidden) stop(); };
    handlers.current = { change, stop };
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      alive = false;
      stop();
      window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', onVisibility);
      handlers.current = { change: () => {}, stop: () => {} };
    };
  }, [enabled, send]);

  const change = useCallback(value => handlers.current.change(value), []);
  const stop = useCallback(() => handlers.current.stop(), []);
  return { change, stop };
}