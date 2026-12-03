import { useEffect, useRef, useState } from "react";
import { MessageCircle, Send, X } from "lucide-react";
import { publicWebchatApi as api } from "../../services/widget/webchat-public.api";
import "./WebChatWidget.css";

const key = new URLSearchParams(window.location.search).get("key") || "";
const post = (type) => {
  if (window.parent !== window) window.parent.postMessage({ type }, "*");
};
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pauseFor = (n) => [5000, 10000, 30000][Math.min(n, 2)];
const errorText = (e) =>
  e.errors?.map?.((x) => x.message).join(" · ") ||
  e.message ||
  "Connection failed.";
function contrast(hex) {
  const rgb = /^#[0-9a-f]{6}$/i.test(hex)
    ? hex
        .slice(1)
        .match(/../g)
        .map((x) => parseInt(x, 16) / 255)
    : [0, 0, 0];
  const lum = rgb
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
  return lum > 0.179 ? "#111" : "#fff";
}
function WidgetIcon({ src, size = 26 }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return src && !failed ? (
    <img src={src} alt="" onError={() => setFailed(true)} />
  ) : (
    <MessageCircle size={size} />
  );
}
export default function WebChatWidget() {
  const [config, setConfig] = useState(null);
  const [open, setOpen] = useState(false);
  const [tokenReady, setTokenReady] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [messages, setMessages] = useState([]);
  const [pending, setPending] = useState([]);
  const [closed, setClosed] = useState(false);
  const [sending, setSending] = useState(false);
  const [typing, setTyping] = useState(false);
  const [paused, setPaused] = useState(false);
  const token = useRef("");
  const cursor = useRef(0);
  const conversation = useRef(null);
  const epoch = useRef(0);
  const opened = useRef(false);
  const blocked = useRef(false);
  const pauseUntil = useRef(0);
  const active = useRef(false);
  const sendingLock = useRef(false);
  const renewal = useRef(null);
  const input = useRef(null);
  const bubble = useRef(null);
  const bottom = useRef(null);
  const wake = useRef(() => {});
  const typingTimer = useRef(null);
  const sendController = useRef(null);
  const close = () => {
    opened.current = false;
    setOpen(false);
    post("bellbee:close");
    requestAnimationFrame(() => bubble.current?.focus());
  };
  const pause = () => {
    pauseUntil.current = Date.now() + 45000;
    setPaused(true);
    wake.current();
  };
  const disable = () => {
    blocked.current = true;
    setUnavailable(true);
    setError("Chat is not available right now.");
  };
  const refreshToken = async (previous) => {
    if (token.current && token.current !== previous) return token.current;
    if (!renewal.current) {
      post("bellbee:need-token");
      renewal.current = (async () => {
        for (let i = 0; i < 80 && active.current && !blocked.current; i++) {
          await delay(250);
          if (token.current && token.current !== previous) return token.current;
        }
        throw new Error("Connecting… Please retry.");
      })().finally(() => {
        renewal.current = null;
      });
    }
    return renewal.current;
  };
  useEffect(() => {
    active.current = true;
    const controller = new AbortController();
    const receive = (event) => {
      if (event.source !== window.parent || window.parent === window) return;
      const data = event.data;
      if (
        data?.type === "bellbee:token" &&
        typeof data.token === "string" &&
        data.token
      ) {
        token.current = data.token;
        blocked.current = false;
        setTokenReady(true);
        setUnavailable(false);
        setError("");
        wake.current();
      } else if (data?.type === "bellbee:closed") {
        opened.current = false;
        setOpen(false);
        requestAnimationFrame(() => bubble.current?.focus());
      } else if (data?.type === "bellbee:unavailable") {
        if (data.reason === "disabled") {
          blocked.current = true;
          setUnavailable(true);
          setError("Chat is not available right now.");
        } else {
          token.current = "";
          setTokenReady(false);
          setError("Connecting…");
        }
      }
    };
    window.addEventListener("message", receive);
    post("bellbee:ready");
    if (key && window.parent !== window)
      api
        .config(key, controller.signal)
        .then((c) => {
          if (!controller.signal.aborted) setConfig(c);
        })
        .catch(() => {
          if (!controller.signal.aborted) setConfig(null);
        });
    return () => {
      active.current = false;
      controller.abort();
      sendController.current?.abort();
      clearTimeout(typingTimer.current);
      window.removeEventListener("message", receive);
    };
  }, []);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        opened.current = false;
        setOpen(false);
        post("bellbee:close");
        requestAnimationFrame(() => bubble.current?.focus());
      }
    };
    window.addEventListener("keydown", onKey);
    if (tokenReady) input.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open, tokenReady]);
  useEffect(() => {
    if (open) bottom.current?.scrollIntoView({ block: "end" });
  }, [messages, pending, open, typing]);
  useEffect(() => {
    if (!tokenReady) return undefined;
    let stopped = false,
      timer,
      running = false,
      failures = 0;
    const controller = new AbortController();
    const schedule = (ms) => {
      clearTimeout(timer);
      if (!stopped) timer = setTimeout(poll, ms);
    };
    async function poll() {
      if (stopped || running || blocked.current || !token.current) return;
      if (Date.now() < pauseUntil.current) {
        schedule(pauseUntil.current - Date.now());
        return;
      }
      setPaused(false);
      running = true;
      const before = epoch.current,
        used = token.current;
      let interval =
        opened.current && document.visibilityState === "visible" ? 3000 : 17000;
      try {
        const data = await api.messages(
          key,
          used,
          cursor.current,
          controller.signal,
        );
        if (stopped || before !== epoch.current) return;
        if (
          conversation.current &&
          data.conversation_id !== conversation.current
        ) {
          conversation.current = data.conversation_id;
          cursor.current = 0;
          setMessages([]);
          interval = 0;
          return;
        }
        conversation.current = data.conversation_id;
        cursor.current = data.next_after_seq;
        setClosed(data.status === "closed");
        const items = Array.isArray(data.items) ? data.items : [];
        setMessages((old) =>
          [...new Map([...old, ...items].map((m) => [m.id, m])).values()].sort(
            (a, b) => a.seq - b.seq,
          ),
        );
        setPending((old) =>
          old.filter((p) => !items.some((m) => m.id === p.message_id)),
        );
        if (items.some((m) => m.role === "assistant" || m.role === "agent")) {
          clearTimeout(typingTimer.current);
          setTyping(false);
        }
        failures = 0;
        if (items.length === 50) interval = 0;
      } catch (e) {
        if (stopped) return;
        if (e.status === 401) {
          if (token.current === used) {
            token.current = "";
            setTokenReady(false);
            post("bellbee:need-token");
          }
          interval = 5000;
        } else if (e.status === 409 || e.status === 403 || e.status === 404) {
          blocked.current = true;
          setUnavailable(true);
          setError("Chat is not available right now.");
        } else if (e.status === 429) {
          pauseUntil.current = Date.now() + 45000;
          setPaused(true);
          interval = 45000;
        } else {
          interval = pauseFor(failures++);
        }
      } finally {
        running = false;
        if (!stopped && !blocked.current) schedule(interval);
      }
    }
    wake.current = () => {
      if (!running) schedule(0);
    };
    document.addEventListener("visibilitychange", wake.current);
    const listener = wake.current;
    schedule(0);
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller.abort();
      document.removeEventListener("visibilitychange", listener);
      wake.current = () => {};
    };
  }, [tokenReady]);
  const send = async (value, existing) => {
    const clean = value.trim();
    if (
      !clean ||
      clean.length > 2000 ||
      sendingLock.current ||
      !token.current ||
      blocked.current ||
      Date.now() < pauseUntil.current
    )
      return;
    const id = existing?.localId || crypto.randomUUID();
    sendingLock.current = true;
    setSending(true);
    setError("");
    const controller = new AbortController();
    sendController.current = controller;
    setPending((old) => [
      ...old.filter((p) => p.localId !== id),
      { localId: id, text: clean, state: "sending" },
    ]);
    if (!existing) setText("");
    let refreshed = false;
    try {
      let result;
      for (let attempt = 0; attempt < 3; attempt++) {
        const used = token.current;
        try {
          result = await api.send(key, used, clean, id, controller.signal);
          break;
        } catch (e) {
          if (controller.signal.aborted) throw e;
          if (e.status === 401 && !refreshed) {
            refreshed = true;
            await refreshToken(used);
            attempt--;
            continue;
          }
          if ((e.status === 0 || e.status >= 500) && attempt < 2) {
            await delay(pauseFor(attempt));
            if (controller.signal.aborted) throw e;
            continue;
          }
          throw e;
        }
      }
      if (!active.current || controller.signal.aborted) return;
      if (conversation.current !== result.conversation_id) {
        epoch.current++;
        conversation.current = result.conversation_id;
        cursor.current = 0;
        setMessages([]);
        setPending((old) =>
          old.filter((p) => p.state !== "sent" || p.localId === id),
        );
      }
      setClosed(false);
      setPending((old) =>
        old.map((p) =>
          p.localId === id
            ? { ...p, message_id: result.message_id, state: "sent" }
            : p,
        ),
      );
      if (config?.ai_available) {
        setTyping(true);
        clearTimeout(typingTimer.current);
        typingTimer.current = setTimeout(() => setTyping(false), 30000);
      }
      wake.current();
    } catch (e) {
      if (!active.current || controller.signal.aborted) return;
      setPending((old) =>
        old.map((p) => (p.localId === id ? { ...p, state: "failed" } : p)),
      );
      if ([403, 404, 409].includes(e.status)) disable();
      else if (e.status === 429) {
        pause();
        setError("Too many messages. Please wait before retrying.");
      } else setError(errorText(e));
    } finally {
      sendingLock.current = false;
      if (active.current) setSending(false);
    }
  };
  if (!config?.open || !config.widget) return null;
  const settings = config.widget,
    color = settings.brand_color;
  if (!open)
    return (
      <div className="bw-bubble-wrap">
        <button
          ref={bubble}
          className="bw-bubble"
          style={{ backgroundColor: color, color: contrast(color) }}
          aria-label="Open chat"
          aria-expanded="false"
          onClick={() => {
            opened.current = true;
            setOpen(true);
            post("bellbee:open");
            wake.current();
          }}
        >
          <WidgetIcon src={settings.icon_url} />
        </button>
      </div>
    );
  const disabled = !tokenReady || unavailable || paused || sending;
  const shownPending = pending.filter(
    (p) => !messages.some((m) => m.id === p.message_id),
  );
  return (
    <main className="bw-window" aria-label="Website chat">
      <header
        className="bw-header"
        style={{ backgroundColor: color, color: contrast(color) }}
      >
        <div className="bw-avatar">
          <WidgetIcon src={settings.icon_url} size={22} />
        </div>
        <div>
          <strong>Chat with us</strong>
          {settings.expected_reply_time && (
            <small>{settings.expected_reply_time}</small>
          )}
        </div>
        <button aria-label="Close chat" onClick={close}>
          <X size={22} />
        </button>
      </header>
      <section
        className="bw-messages"
        aria-live="polite"
        aria-relevant="additions text"
      >
        <div className="bw-greeting">{settings.greeting}</div>
        {!messages.length && !pending.length && (
          <div className="bw-quick">
            {settings.quick_replies?.map((r) => (
              <button key={r} disabled={disabled} onClick={() => send(r)}>
                {r}
              </button>
            ))}
          </div>
        )}
        {messages.map((m) => (
          <article
            key={m.id}
            className={`bw-message ${m.role === "visitor" ? "bw-visitor" : "bw-answer"}`}
          >
            {m.role === "agent" && <small>Team</small>}
            <div>{m.text}</div>
            {m.images?.map((img, i) => (
              <img
                key={`${img.product_id}-${i}`}
                src={img.url}
              alt="Product"
                loading="lazy"
              />
            ))}
          </article>
        ))}
        {shownPending.map((p) => (
          <article key={p.localId} className="bw-message bw-visitor">
            <div>{p.text}</div>
            <small>
              {p.state === "sending"
                ? "Sending…"
                : p.state === "failed"
                  ? "Not sent"
                  : "Sent"}
            </small>
            {p.state === "failed" && (
              <button disabled={disabled} onClick={() => send(p.text, p)}>
                Retry
              </button>
            )}
          </article>
        ))}
        {typing && <small>Assistant is typing…</small>}
        {closed && (
          <small>
            This conversation was closed. Send a message to start a new one.
          </small>
        )}
        {!tokenReady && !unavailable && <small>Connecting…</small>}
        <div ref={bottom} />
      </section>
      {error && (
        <div className="bw-error" role="alert">
          {error}
        </div>
      )}
      {paused && (
        <div className="bw-error">Please wait before sending again.</div>
      )}
      <form
        className="bw-compose"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <input
          ref={input}
          aria-label="Type your message"
          placeholder="Type your message…"
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={unavailable || !tokenReady}
        />
        <button aria-label="Send message" disabled={disabled || !text.trim()}>
          <Send size={19} />
        </button>
      </form>
      <footer>Powered by Bellbee AI</footer>
    </main>
  );
}
