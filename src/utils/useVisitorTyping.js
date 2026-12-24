import { useCallback, useEffect, useRef } from "react";
import { publicWebchatApi } from "../services/widget/webchat-public.api";

// A single serialized heartbeat per visitor session. Never transmit draft text.
export default function useVisitorTyping({ enabled, key, getToken, renew }) {
  const latest = useRef({ getToken, renew });
  latest.current = { getToken, renew };
  const actions = useRef({});
  const backoffRef = useRef({ key: "", until: 0 });
  useEffect(() => {
    if (!enabled || !key) { actions.current = {}; return; }
    let alive = true, active = false, stopped = false, last = 0;
    if (backoffRef.current.key !== key) backoffRef.current = { key, until: 0 };
    const limited = () => Date.now() < backoffRef.current.until;
    let timer, idle, sentToken, queue = Promise.resolve();
    const clear = () => { clearInterval(timer); clearTimeout(idle); timer = idle = null; };
    function submit(value) {
      queue = queue.then(async () => {
        if (value && (!alive || !active || stopped || limited())) return;
        const token = value ? latest.current.getToken() : sentToken;
        if (!token || (!value && !sentToken)) return;
        if (value) sentToken = token;
        else sentToken = null;
        try { await publicWebchatApi.typing(key, token, value); }
        catch (e) {
          if (e.status === 429) {
            if (backoffRef.current.key === key) backoffRef.current.until = Date.now() + (e.retryAfterMs || 60000);
            active = false; sentToken = null; clear();
          } else if (e.status === 401 && value && alive) {
            active = false; sentToken = null; clear();
            try { await latest.current.renew?.(token); } catch { /* best effort */ }
          } else if ([404, 409, 422, 503].includes(e.status)) {
            stopped = true; active = false; sentToken = null; clear();
          }
        }
      });
      return queue;
    }
    function stop() {
      clear();
      if (active || sentToken) { active = false; submit(false); }
    }
    function change(value) {
      if (!String(value || "").trim()) { stop(); return; }
      if (!alive || stopped || limited() || document.hidden) return;
      last = Date.now(); clearTimeout(idle); idle = setTimeout(stop, 3000);
      if (active) return;
      active = true; submit(true);
      timer = setInterval(() => {
        if (document.hidden || Date.now() - last >= 3000) stop();
        else submit(true);
      }, 3000);
    }
    function pagehide() {
      clear(); active = false;
      if (sentToken) publicWebchatApi.stopTypingKeepalive(key, sentToken);
      sentToken = null;
    }
    const visibility = () => { if (document.hidden) stop(); };
    actions.current = { change, stop };
    window.addEventListener("pagehide", pagehide);
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      alive = false; stop(); actions.current = {};
      window.removeEventListener("pagehide", pagehide);
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [enabled, key]);
  return {
    change: useCallback(value => actions.current.change?.(value), []),
    stop: useCallback(() => actions.current.stop?.(), []),
  };
}