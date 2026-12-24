import { useCallback, useEffect, useRef, useState } from "react";
import useVisitorTyping from "../../utils/useVisitorTyping";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { X, MessageCircle } from "lucide-react";
import ChatbotHeader from "./ChatbotHeader";
import ChatbotForm from "./ChatbotForm";
import ChatWindow from "./ChatWindow";
import { officialChatbotApi as api } from "../service/platformChatbotService";
import { contrastColor, validHex } from "../../utils/widgetPrechat";
import { mergeVisitorMessages } from "../dashboard/common/messageRevisions";
import "./Chatbot.css";
gsap.registerPlugin(useGSAP);
const storageKey = (key) => `bellbee:official-chatbot:${key}`;
function stored(key) {
  try {
    return sessionStorage.getItem(storageKey(key)) || "";
  } catch {
    return "";
  }
}
function persist(key, value) {
  try {
    if (value) sessionStorage.setItem(storageKey(key), value);
    else sessionStorage.removeItem(storageKey(key));
  } catch {
    /* storage unavailable */
  }
}
function merge(old, next, changed) {
  return mergeVisitorMessages(old, next, changed);
}
const friendly = (e) =>
  e?.code === "WEBCHAT_403_CHALLENGE"
    ? "Security verification was rejected. Please retry the check."
    : /timeout/i.test(e?.message || "")
      ? "Connection timed out. Please try again."
      : e?.status === 429
        ? "Too many requests. Please try again shortly."
        : e?.status === 401 || e?.status === 410
          ? "Your chat session has expired. Start a new chat."
          : e?.status === 422
            ? "Please check your details or message and try again."
            : "Chat service is temporarily unavailable. Please retry.";
export default function Chatbot() {
  const widgetRef = useRef(null),
    panelRef = useRef(null),
    messagesEndRef = useRef(null),
    inputRef = useRef(null);
  const [config, setConfig] = useState(null),
    [key, setKey] = useState(""),
    [isOpen, setOpen] = useState(false),
    [session, setSession] = useState(null),
    [customer, setCustomer] = useState(null),
    [messages, setMessages] = useState([]),
    [pendingMessage, setPendingMessage] = useState(null),
    [handover, setHandover] = useState(null),
    [staffTyping, setStaffTyping] = useState(false),
    [closed, setClosed] = useState(false),
    [sending, setSending] = useState(false),
    [error, setError] = useState(""),
    [epoch, setEpoch] = useState(0),
    [connectionError, setConnectionError] = useState(""),
    [notice, setNotice] = useState(null);
  const [aiTyping, setAiTyping] = useState(false);
  const staffExpiry = useRef(null);
  useEffect(() => () => clearTimeout(staffExpiry.current), []);
  const noticeTimer = useRef(null);
  const notify = useCallback((text, type) => {
    clearTimeout(noticeTimer.current);
    setNotice({ text, type });
    noticeTimer.current = setTimeout(() => setNotice(null), 4500);
  }, []);
  useEffect(() => () => clearTimeout(noticeTimer.current), []);
  const current = useRef({
    key: "",
    session: null,
    after: 0,
    contact: null,
    attempt: null,
    lock: false,
    gen: 0,
  });
  const mounted = useRef(true);
  const renewal = useRef(null);
  const renewVisitor = useCallback(async previous => {
    const s = current.current, gen = s.gen, resume = stored(s.key);
    if (s.session?.visitor_token && s.session.visitor_token !== previous) return s.session.visitor_token;
    if (!resume || !previous) return;
    if (renewal.current?.token === previous) return renewal.current.promise;
    const promise = (async () => {
      const result = await api.session(s.key, { resume_secret: resume });
      if (!mounted.current || s.gen !== gen || s.session?.visitor_token !== previous || !result?.visitor_token) return;
      if (result.resume_secret) persist(s.key, result.resume_secret);
      s.session = result; setSession(result);
      return result.visitor_token;
    })();
    renewal.current = { token: previous, promise };
    try { return await promise; }
    finally { if (renewal.current?.promise === promise) renewal.current = null; }
  }, []);
  const visitorTyping = useVisitorTyping({
    key, enabled: !!session && isOpen && !closed && config?.open === true,
    getToken: () => current.current.session?.visitor_token,
    renew: renewVisitor,
  });
  const reset = useCallback((clear = false) => {
    const s = current.current;
    if (clear && s.key) persist(s.key, "");
    s.session = null;
    s.after = 0;
    s.contact = null;
    s.attempt = null;
    s.lock = false;
    s.gen += 1;
    setSession(null);
    setCustomer(null);
    setMessages([]);
    setPendingMessage(null);
    setHandover(null);
    clearTimeout(staffExpiry.current);
    setAiTyping(false);
    setStaffTyping(false);
    setClosed(false);
    setSending(false);
    setError("");
    setEpoch((v) => v + 1);
  }, []);
  const refreshConfig = useRef(() => {});
  useEffect(() => {
    mounted.current = true;
    let active = true,
      timer,
      working = false,
      lastConfigAt = 0,
      delay = 15000;
    const c = new AbortController();
    async function load() {
      if (!active || working) return;
      working = true;
      clearTimeout(timer);
      try {
        const discovery = await api.discover(c.signal);
        const found = discovery.public_key;
        const next = await api.config(found, c.signal);
        if (!active) return;
        if (current.current.key !== found) {
          if (current.current.key) persist(current.current.key, "");
          reset();
          current.current.key = found;
          setKey(found);
        }
        lastConfigAt = Date.now();
        setConnectionError("");
        delay = Math.min(
          15000,
          Math.max(1000, (Number(next?.lease_seconds) || 60) * 500),
        );
        if (next?.open !== true || !next.widget) {
          reset();
          setOpen(false);
          setConfig(null);
        } else setConfig(next);
      } catch (e) {
        if (active) {
          if ([403, 404, 409, 410].includes(e.status)) {
            setConfig(null);
            setOpen(false);
            reset();
          } else {
            setConnectionError(
              "Chat connection interrupted. Your details are preserved.",
            );
          }
          delay = Math.min(delay * 2, 30000);
        }
      } finally {
        working = false;
        if (active) timer = setTimeout(load, delay);
      }
    }
    refreshConfig.current = () => {
      if (Date.now() - lastConfigAt > 1000) load();
    };
    load();
    return () => {
      mounted.current = false;
      active = false;
      c.abort();
      clearTimeout(timer);
      refreshConfig.current = () => {};
    };
  }, [reset]);
  useEffect(() => {
    if (!isOpen || closed) {
      setAiTyping(false); setStaffTyping(false); clearTimeout(staffExpiry.current);
    }
  }, [isOpen, closed]);
  const realtime = config?.realtime === true;
  useEffect(() => {
    if (!key || !realtime) return;
    let ws;
    try {
      ws = new WebSocket(api.ws(key));
      ws.onmessage = () => refreshConfig.current();
      ws.onclose = () => refreshConfig.current();
    } catch {
      /* periodic config polling remains active */
    }
    return () => {
      if (ws) {
        ws.onclose = null;
        ws.onmessage = null;
        ws.close();
      }
    };
  }, [key, realtime]);
  useGSAP(
    () => {
      if (isOpen && panelRef.current)
        gsap.fromTo(
          panelRef.current,
          { y: 22, opacity: 0, scale: 0.96 },
          { y: 0, opacity: 1, scale: 1, duration: 0.4, ease: "back.out(1.4)" },
        );
    },
    {
      scope: widgetRef,
      dependencies: [isOpen, Boolean(session)],
      revertOnUpdate: true,
    },
  );
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "end",
    });
  }, [messages, pendingMessage]);
  useEffect(() => {
    if (isOpen && session) inputRef.current?.focus();
  }, [isOpen, session]);
  const apply = useCallback((data) => {
    const s = current.current;
    if (!Array.isArray(data?.items))
      throw new Error("Invalid message history.");
    setMessages((old) => merge(old, data.items, data.changed_messages));
    s.after = Math.max(
      s.after,
      Number(data.next_after_seq) || 0,
      ...data.items.map((m) => Number(m.seq) || 0),
    );
    setHandover(data.handover || null);
    clearTimeout(staffExpiry.current);
    const remaining = Date.parse(data.staff_typing_until || "") - Date.now();
    const typing = data.staff_typing === true && remaining > 0 && data.status !== "closed";
    setStaffTyping(typing);
    if (typing) staffExpiry.current = setTimeout(() => setStaffTyping(false), Math.min(6000, remaining));
    setAiTyping(data.ai_typing === true && data.status !== "closed" &&
      !data.items.some(item => ["assistant", "agent"].includes(item.role)));
    setClosed(data.status === "closed");
  }, []);
  const start = async (contact, token) => {
    const s = current.current,
      gen = s.gen;
    if (s.lock) throw new Error("Chat connection is already in progress.");
    s.lock = true;
    try {
      const resume = stored(s.key);
      const body = {
        ...(resume ? { resume_secret: resume } : {}),
        ...(token ? { turnstile_token: token } : {}),
      };
      const result = await api.session(s.key, body);
      if (!mounted.current || gen !== s.gen) return;
      if (!result?.visitor_token) throw new Error("Invalid visitor session.");
      if (result.resume_secret) persist(s.key, result.resume_secret);
      s.session = result;
      s.contact = contact;
      s.after = 0;
      setCustomer(contact);
      setSession(result);
      setError("");
      notify("Chat connected successfully.", "success");
    } catch (e) {
      if (gen === s.gen) {
        if ([401, 404, 410].includes(e.status)) persist(s.key, "");
        const failure = new Error(friendly(e));
        failure.errors = e.errors;
        failure.status = e.status;
        failure.code = e.code;
        throw failure;
      }
    } finally {
      if (gen === s.gen) s.lock = false;
    }
  };
  useEffect(() => {
    if (!session || !key || !isOpen) return;
    let active = true,
      timer,
      delay = 3000;
    const c = new AbortController();
    const gen = current.current.gen;
    const poll = async () => {
      if (!active) return;
      try {
        if (!document.hidden) {
          const d = await api.messages(
            key,
            session.visitor_token,
            current.current.after,
            c.signal,
          );
          if (active && gen === current.current.gen) {
            apply(d);
            delay = 3000;
          }
        }
      } catch (e) {
        if (active && gen === current.current.gen) {
          if (e.status === 401) {
            try {
              if (await renewVisitor(session.visitor_token)) return;
            } catch { /* normal session recovery below */ }
            if (!active || gen !== current.current.gen) return;
          }
          setError(friendly(e));
          if ([401, 404, 410].includes(e.status)) {
            persist(key, "");
            reset();
            refreshConfig.current();
            return;
          }
          if (e.code === "WEBCHAT_409_UNAVAILABLE") refreshConfig.current();
          delay = Math.min(delay * 2, 20000);
        }
      } finally {
        if (active) timer = setTimeout(poll, delay);
      }
    };
    poll();
    return () => {
      active = false;
      c.abort();
      clearTimeout(timer);
    };
  }, [session, key, isOpen, apply, reset, renewVisitor]);
  const send = async (value) => {
    const text = value.trim(),
      s = current.current,
      gen = s.gen;
    if (!s.session || s.lock || !text || text.length > 800 || closed)
      return false;
    visitorTyping.stop();
    s.lock = true;
    setSending(true);
    setError("");
    try {
      if (!s.attempt || s.attempt.text !== text)
        s.attempt = { text, id: crypto.randomUUID() };
      const pending = {
        id: `pending:${s.attempt.id}`,
        role: "visitor",
        text,
        created_at: new Date().toISOString(),
        after: s.after,
        pending: true,
      };
      setPendingMessage(pending);
      const accepted = await api.send(
        s.key,
        s.session.visitor_token,
        text,
        s.attempt.id,
        undefined,
        s.contact,
      );
      if (!mounted.current || gen !== s.gen) return false;
      if (
        typeof accepted?.message_id !== "string" ||
        !accepted.message_id ||
        !Number.isInteger(accepted.seq)
      )
        throw new Error("Invalid message acceptance response.");
      const row = {
        id: accepted.message_id,
        seq: accepted.seq,
        role: "visitor",
        text,
        created_at: pending.created_at,
        images: [],
        blocks: [],
      };
      setMessages((old) =>
        old.some((m) => m.id === row.id) ? old : merge(old, [row]),
      );
      s.attempt = null;
      s.contact = null;
      return true;
    } catch (e) {
      if (gen === s.gen) {
        setError(friendly(e));
        if ([401, 404, 410].includes(e.status)) {
          persist(s.key, "");
          reset();
          refreshConfig.current();
        } else if (e.code === "WEBCHAT_422_CONTACT") {
          reset();
          setError("Please enter your contact details again.");
        } else if (e.code === "WEBCHAT_409_UNAVAILABLE")
          refreshConfig.current();
      }
      return false;
    } finally {
      if (gen === s.gen) {
        setPendingMessage(null);
        s.lock = false;
        setSending(false);
      }
    }
  };
  const cancel = async () => {
    const s = current.current,
      gen = s.gen;
    if (s.lock || !s.session || !handover?.can_cancel) return;
    s.lock = true;
    setSending(true);
    setError("");
    try {
      const d = await api.cancel(s.key, s.session.visitor_token);
      if (gen === s.gen) {
        setHandover(d.handover || null);
        return true;
      }
    } catch (e) {
      if (gen === s.gen) setError(friendly(e));
    } finally {
      if (gen === s.gen) {
        s.lock = false;
        setSending(false);
      }
    }
  };
  const end = async () => {
    if (current.current.lock) return;
    if (handover?.can_cancel && handover.state !== "none") {
      if (!(await cancel())) return;
    }
    reset(true);
  };
  if (!config || !key) return null;
  const color = validHex(config.widget.brand_color)
    ? config.widget.brand_color
    : "#10372a";
  const visibleMessages =
    pendingMessage &&
    !messages.some(
      (m) =>
        m.role === "visitor" &&
        m.text === pendingMessage.text &&
        m.seq > pendingMessage.after,
    )
      ? [...messages, pendingMessage]
      : messages;
  const mapped = visibleMessages.map((m) => ({
    id: m.id,
    sender:
      m.role === "visitor"
        ? "user"
        : m.role === "agent"
          ? "agent"
          : "assistant",
    text: m.text,
    createdAt: m.created_at,
    editedAt: m.edited_at,
    deletedAt: m.deleted_at,
    images: m.deleted_at ? [] : m.images || [],
    blocks: m.deleted_at ? [] : m.blocks || [],
    pending: m.pending === true,
  }));
  return (
    <div
      ref={widgetRef}
      className="bellbee-chatbot"
      style={{
        "--chatbot-brand": color,
        "--chatbot-brand-text": contrastColor(color),
      }}
    >
      {isOpen && (
        <div ref={panelRef} className="chatbot-panel">
          <ChatbotHeader
            screen={session ? "chat" : "form"}
            onEndChat={end}
            replyTime={config.widget.expected_reply_time}
          />
          {notice && (
            <div
              className={`chatbot-local-toast ${notice.type}`}
              role={notice.type === "error" ? "alert" : "status"}
            >
              {notice.text}
            </div>
          )}
          {session ? (
            <ChatWindow
              customer={customer}
              messages={mapped}
              messagesEndRef={messagesEndRef}
              inputRef={inputRef}
              isSending={sending}
              apiError={error}
              onSendMessage={send}
              handover={handover}
              staffTyping={staffTyping}
              aiTyping={aiTyping}
              onTypingChange={visitorTyping.change}
              onStopTyping={visitorTyping.stop}
              onCancel={cancel}
              config={config}
              closed={closed}
            />
          ) : (
            <ChatbotForm
              key={epoch}
              config={config}
              error={error}
              onStartChat={start}
              connectionError={connectionError}
              onRetryConfig={() => refreshConfig.current()}
              onNotice={notify}
            />
          )}
        </div>
      )}
      <button
        className={`chatbot-launcher ${isOpen ? "is-open" : ""}`}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={isOpen ? "Close chat" : "Open chat"}
        aria-expanded={isOpen}
      >
        {isOpen ? (
          <X size={27} strokeWidth={1.8} />
        ) : config.widget.icon_url ? (
          <img
            alt=""
            src={api.icon(key)}
            onError={(e) => {
              e.currentTarget.style.display = "none";
            }}
          />
        ) : (
          <MessageCircle size={27} />
        )}
      </button>
    </div>
  );
}