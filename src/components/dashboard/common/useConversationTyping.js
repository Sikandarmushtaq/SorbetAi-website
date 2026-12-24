import { useCallback, useEffect, useRef, useState } from "react";
import { connectNotificationSocket } from "../../../services/dashboard/notificationSocket";

// Scope to the authenticated workspace and expire every heartbeat locally.
export default function useConversationTyping({ workspaceId, userId, subscribe, socketStatus }) {
  const [entries, setEntries] = useState({});
  const timers = useRef(new Map());
  const seen = useRef(new Set());
  useEffect(() => () => { timers.current.forEach(clearTimeout); timers.current.clear(); }, []);
  const status = useRef(socketStatus);
  if (subscribe) status.current = socketStatus;
  const previousScope = useRef({ workspaceId, userId });
  const scope = useRef(workspaceId);
  scope.current = workspaceId;
  const update = useCallback((id, active, until) => {
    if (!id) return;
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    const ttl = Math.min(6000, Date.parse(until || "") - Date.now());
    const show = active === true && ttl > 0;
    setEntries(old => {
      if (!show && !old[id]) return old;
      const next = { ...old };
      if (show) next[id] = true; else delete next[id];
      return next;
    });
    if (show) timers.current.set(id, setTimeout(() => {
      timers.current.delete(id);
      setEntries(old => { const next = { ...old }; delete next[id]; return next; });
    }, ttl));
  }, []);
  useEffect(() => {
    const activeTimers = timers.current;
    const seenConversations = seen.current;
    const previous = previousScope.current;
    if ((previous.workspaceId && previous.workspaceId !== workspaceId) || previous.userId !== userId) {
      timers.current.forEach(clearTimeout); timers.current.clear(); setEntries({});
    }
    previousScope.current = { workspaceId, userId };
    seen.current.clear();
    if (!workspaceId || !userId) return;
    const event = msg => {
      if (scope.current !== workspaceId || msg.workspace_id !== workspaceId ||
          msg.actor !== "visitor" || typeof msg.conversation_id !== "string" ||
          typeof msg.active !== "boolean") return;
      seen.current.add(msg.conversation_id);
      update(msg.conversation_id, msg.active, msg.until);
    };
    const disconnect = subscribe ? subscribe(event) : connectNotificationSocket({
      userId, onTyping: event, onBadge: () => {}, onNotification: () => {},
      onStatus: state => { status.current = state; if (state !== "connected") seen.current.clear(); },
      onReconnect: () => {},
    });
    return () => {
      disconnect?.();
      activeTimers.forEach(clearTimeout);
      activeTimers.clear();
      seenConversations.clear();
    };
  }, [workspaceId, userId, subscribe, update]);
  useEffect(() => { if (socketStatus !== "connected") seen.current.clear(); }, [socketStatus]);
  const fromPoll = useCallback((id, page) => {
    if (typeof page?.visitor_typing !== "boolean") return;
    if (status.current === "connected" && seen.current.has(id)) return;
    update(id, page.visitor_typing, page.visitor_typing_until);
  }, [update]);
  const clear = useCallback(id => { seen.current.delete(id); update(id, false, null); }, [update]);
  return { entries, fromPoll, clear };
}