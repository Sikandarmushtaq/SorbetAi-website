import {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  MessageCircle,
  Send,
  X,
} from 'lucide-react';

import {
  publicWebchatApi as api,
} from '../../services/widget/webchat-public.api';

import {
  CONTACT_FIELDS,
  EMPTY_CONTACT,
  contactErrorsFromApi,
  contrastColor,
  hasPrechatFields,
  normalizePrechat,
  validateContact,
} from '../../utils/widgetPrechat';

import './WebChatWidget.css';
import './WidgetPrechat.css';

const key =
  new URLSearchParams(
    window.location.search
  ).get('key') || '';

const post = type => {
  if (window.parent !== window) {
    window.parent.postMessage(
      { type },
      '*'
    );
  }
};

const delay = ms =>
  new Promise(resolve =>
    setTimeout(resolve, ms)
  );

const pauseFor = n =>
  [5000, 10000, 30000][
    Math.min(n, 2)
  ];

const errorText = error =>
  error?.errors
    ?.map?.(row => row.message)
    .join(' · ') ||
  error?.message ||
  'Connection failed.';

function WidgetIcon({
  src,
  size = 26,
}) {
  const [failed, setFailed] =
    useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  return src && !failed ? (
    <img
      src={src}
      alt=""
      onError={() => setFailed(true)}
    />
  ) : (
    <MessageCircle size={size} />
  );
}

function mergeMessages(old, incoming) {
  return [
    ...new Map(
      [...old, ...incoming]
        .map(message => [
          message.id,
          message,
        ])
    ).values(),
  ].sort((a, b) => a.seq - b.seq);
}

export default function WebChatWidget() {
  const [config, setConfig] =
    useState(null);

  const [open, setOpen] =
    useState(false);

  const [tokenReady, setTokenReady] =
    useState(false);

  const [historyReady, setHistoryReady] =
    useState(false);

  const [hasHistory, setHasHistory] =
    useState(false);

  const [unavailable, setUnavailable] =
    useState(false);

  const [error, setError] =
    useState('');

  const [historyError, setHistoryError] =
    useState('');

  const [text, setText] =
    useState('');

  const [messages, setMessages] =
    useState([]);

  const [pending, setPending] =
    useState([]);

  const [closed, setClosed] =
    useState(false);

  const [sending, setSending] =
    useState(false);

  const [typing, setTyping] =
    useState(false);

  const [paused, setPaused] =
    useState(false);

  const [contact, setContact] =
    useState(EMPTY_CONTACT);

  const [contactErrors, setContactErrors] =
    useState({});

  const [formComplete, setFormComplete] =
    useState(false);

  const [forceContact, setForceContact] =
    useState(false);

  const token = useRef('');
  const cursor = useRef(0);
  const conversation = useRef(null);
  const epoch = useRef(0);

  const opened = useRef(false);
  const blocked = useRef(false);
  const pauseUntil = useRef(0);
  const active = useRef(false);
  const sendingLock = useRef(false);

  const renewal = useRef(null);
  const normalizedContact = useRef({});

  const input = useRef(null);
  const bubble = useRef(null);
  const bottom = useRef(null);
  const wake = useRef(() => {});
  const typingTimer = useRef(null);
  const sendController = useRef(null);

  const settings = config?.widget;

  const modes = normalizePrechat(
    settings?.prechat_fields
  );

  const hasForm =
    hasPrechatFields(modes);

  const showForm =
    historyReady &&
    hasForm &&
    (!hasHistory || forceContact) &&
    !formComplete;

  const close = () => {
    opened.current = false;
    setOpen(false);

    post('bellbee:close');

    requestAnimationFrame(() =>
      bubble.current?.focus()
    );
  };

  const pause = () => {
    pauseUntil.current =
      Date.now() + 45000;

    setPaused(true);
    wake.current();
  };

  const disable = () => {
    blocked.current = true;
    setUnavailable(true);

    setError(
      'Chat is not available right now.'
    );
  };

  const refreshToken = async previous => {
    if (
      token.current &&
      token.current !== previous
    ) {
      return token.current;
    }

    if (!renewal.current) {
      post('bellbee:need-token');

      renewal.current = (async () => {
        for (
          let i = 0;
          i < 80 &&
            active.current &&
            !blocked.current;
          i++
        ) {
          await delay(250);

          if (
            token.current &&
            token.current !== previous
          ) {
            return token.current;
          }
        }

        throw new Error(
          'Connecting… Please retry.'
        );
      })().finally(() => {
        renewal.current = null;
      });
    }

    return renewal.current;
  };

  useEffect(() => {
    active.current = true;

    const controller =
      new AbortController();

    const receive = event => {
      if (
        event.source !== window.parent ||
        window.parent === window
      ) return;

      const data = event.data;

      if (
        data?.type === 'bellbee:token' &&
        typeof data.token === 'string' &&
        data.token
      ) {
        token.current = data.token;

        blocked.current = false;

        setTokenReady(true);
        setUnavailable(false);
        setError('');

        wake.current();
      } else if (
        data?.type === 'bellbee:closed'
      ) {
        opened.current = false;
        setOpen(false);

        requestAnimationFrame(() =>
          bubble.current?.focus()
        );
      } else if (
        data?.type === 'bellbee:unavailable'
      ) {
        if (data.reason === 'disabled') {
          blocked.current = true;

          setUnavailable(true);

          setError(
            'Chat is not available right now.'
          );
        } else {
          token.current = '';
          setTokenReady(false);

          setError('Connecting…');
        }
      }
    };

    window.addEventListener(
      'message',
      receive
    );

    post('bellbee:ready');

    if (
      key &&
      window.parent !== window
    ) {
      api.config(
        key,
        controller.signal
      )
        .then(data => {
          if (
            !controller.signal.aborted
          ) {
            setConfig(data);
          }
        })
        .catch(() => {
          if (
            !controller.signal.aborted
          ) {
            setConfig(null);
          }
        });
    }

    return () => {
      active.current = false;

      controller.abort();

      sendController.current?.abort();

      clearTimeout(
        typingTimer.current
      );

      window.removeEventListener(
        'message',
        receive
      );
    };
  }, []);

  useEffect(() => {
    if (!open) return undefined;

    const onKey = e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    };

    window.addEventListener(
      'keydown',
      onKey
    );

    if (
      tokenReady &&
      historyReady &&
      !showForm
    ) {
      input.current?.focus();
    }

    return () =>
      window.removeEventListener(
        'keydown',
        onKey
      );
  }, [
    open,
    tokenReady,
    historyReady,
    showForm,
  ]);

  useEffect(() => {
    if (open && !showForm) {
      bottom.current?.scrollIntoView({
        block: 'end',
      });
    }
  }, [
    messages,
    pending,
    typing,
    open,
    showForm,
  ]);

  useEffect(() => {
    if (!tokenReady) {
      return undefined;
    }

    let stopped = false;
    let timer;
    let running = false;
    let failures = 0;

    const controller =
      new AbortController();

    const schedule = ms => {
      clearTimeout(timer);

      if (!stopped) {
        timer = setTimeout(poll, ms);
      }
    };

    async function poll() {
      if (
        stopped ||
        running ||
        blocked.current ||
        !token.current
      ) return;

      if (
        Date.now() < pauseUntil.current
      ) {
        schedule(
          pauseUntil.current - Date.now()
        );

        return;
      }

      setPaused(false);

      running = true;

      const before = epoch.current;
      const used = token.current;

      let interval =
        opened.current &&
        document.visibilityState === 'visible'
          ? 3000
          : 17000;

      try {
        const data = await api.messages(
          key,
          used,
          cursor.current,
          controller.signal
        );

        if (
          stopped ||
          before !== epoch.current
        ) return;

        if (
          conversation.current &&
          data.conversation_id !==
            conversation.current
        ) {
          conversation.current =
            data.conversation_id;

          cursor.current = 0;

          setMessages([]);

          interval = 0;

          return;
        }

        conversation.current =
          data.conversation_id;

        cursor.current =
          data.next_after_seq ??
          cursor.current;

        const items =
          Array.isArray(data.items)
            ? data.items
            : [];

        if (
          data.conversation_id ||
          items.length
        ) {
          setHasHistory(true);
        }

        setHistoryReady(true);
        setHistoryError('');

        setClosed(
          data.status === 'closed'
        );

        setMessages(old =>
          mergeMessages(old, items)
        );

        setPending(old =>
          old.filter(
            row =>
              !items.some(
                item =>
                  item.id === row.message_id
              )
          )
        );

        if (
          items.some(
            item =>
              item.role === 'assistant' ||
              item.role === 'agent'
          )
        ) {
          clearTimeout(
            typingTimer.current
          );

          setTyping(false);
        }

        failures = 0;

        if (items.length === 50) {
          interval = 0;
        }
      } catch (e) {
        if (stopped) return;

        if (e.status === 401) {
          if (token.current === used) {
            token.current = '';

            setTokenReady(false);

            post('bellbee:need-token');
          }

          interval = 5000;
        } else if (
          [403, 404, 409].includes(e.status)
        ) {
          blocked.current = true;

          setUnavailable(true);

          setError(
            'Chat is not available right now.'
          );
        } else if (e.status === 429) {
          pauseUntil.current =
            Date.now() + 45000;

          setPaused(true);

          interval = 45000;
        } else {
          interval = pauseFor(failures++);

          setHistoryError(
            'Connection interrupted. Reconnecting…'
          );
        }
      } finally {
        running = false;

        if (
          !stopped &&
          !blocked.current
        ) {
          schedule(interval);
        }
      }
    }

    wake.current = () => {
      if (!running) schedule(0);
    };

    const listener = wake.current;

    document.addEventListener(
      'visibilitychange',
      listener
    );

    window.addEventListener(
      'online',
      listener
    );

    schedule(0);

    return () => {
      stopped = true;

      clearTimeout(timer);

      controller.abort();

      document.removeEventListener(
        'visibilitychange',
        listener
      );

      window.removeEventListener(
        'online',
        listener
      );

      wake.current = () => {};
    };
  }, [tokenReady]);

  const startConversation = e => {
    e.preventDefault();

    const validation =
      validateContact(contact, modes);

    setContactErrors(
      validation.errors
    );

    if (!validation.valid) return;

    normalizedContact.current =
      validation.contact;

    setFormComplete(true);
    setError('');
  };

  const send = async (
    value,
    existing
  ) => {
    const clean =
      String(value || '').trim();

    if (
      !clean ||
      clean.length > 2000 ||
      sendingLock.current ||
      !token.current ||
      !historyReady ||
      showForm ||
      blocked.current ||
      Date.now() < pauseUntil.current
    ) return;

    const needsContact =
      (!conversation.current ||
        forceContact) &&
      hasForm;

    let payloadContact =
      existing?.contact;

    if (needsContact && !existing) {
      const validation =
        validateContact(contact, modes);

      if (!validation.valid) {
        setContactErrors(
          validation.errors
        );

        setFormComplete(false);

        return;
      }

      payloadContact =
        normalizedContact.current;
    }

    const id =
      existing?.localId ||
      crypto.randomUUID();

    sendingLock.current = true;

    setSending(true);
    setError('');

    const controller =
      new AbortController();

    sendController.current =
      controller;

    setPending(old => [
      ...old.filter(
        row => row.localId !== id
      ),
      {
        localId: id,
        text: clean,
        contact: payloadContact,
        state: 'sending',
      },
    ]);

    if (!existing) setText('');

    let refreshed = false;

    try {
      let result;

      for (
        let attempt = 0;
        attempt < 3;
        attempt++
      ) {
        const used = token.current;

        try {
          result = await api.send(
            key,
            used,
            clean,
            id,
            controller.signal,
            payloadContact
          );

          break;
        } catch (e) {
          if (
            controller.signal.aborted
          ) throw e;

          if (
            e.status === 401 &&
            !refreshed
          ) {
            refreshed = true;

            await refreshToken(used);

            attempt--;

            continue;
          }

          if (
            (
              e.status === 0 ||
              e.status >= 500
            ) &&
            attempt < 2
          ) {
            await delay(
              pauseFor(attempt)
            );

            if (
              controller.signal.aborted
            ) throw e;

            continue;
          }

          throw e;
        }
      }

      if (
        !active.current ||
        controller.signal.aborted
      ) return;

      if (
        conversation.current !==
          result.conversation_id
      ) {
        epoch.current++;

        conversation.current =
          result.conversation_id;

        cursor.current = 0;

        setMessages([]);

        setPending(old =>
          old.filter(
            row =>
              row.state !== 'sent' ||
              row.localId === id
          )
        );
      }

      setHasHistory(true);
      setFormComplete(true);
      setForceContact(false);
      setClosed(false);

      setContactErrors({});

      normalizedContact.current = {};

      setPending(old =>
        old.map(row =>
          row.localId === id
            ? {
                ...row,
                contact: undefined,
                message_id:
                  result.message_id,
                state: 'sent',
              }
            : row
        )
      );

      if (config?.ai_available) {
        setTyping(true);

        clearTimeout(
          typingTimer.current
        );

        typingTimer.current =
          setTimeout(
            () => setTyping(false),
            30000
          );
      }

      wake.current();
    } catch (e) {
      if (
        !active.current ||
        controller.signal.aborted
      ) return;

      const errors =
        contactErrorsFromApi(e);

      if (
        e.status === 422 &&
        (
          e.code === 'WEBCHAT_422_CONTACT' ||
          Object.keys(errors).length
        )
      ) {
        setContactErrors(errors);

        setForceContact(true);
        setFormComplete(false);
        setText(clean);

        setPending(old =>
          old.filter(
            row => row.localId !== id
          )
        );

        setError(
          'Please review your contact details.'
        );

        return;
      }

      setPending(old =>
        old.map(row =>
          row.localId === id
            ? { ...row, state: 'failed' }
            : row
        )
      );

      if (
        [403, 404, 409].includes(e.status)
      ) {
        disable();
      } else if (e.status === 429) {
        pause();

        setError(
          'Too many messages. Please wait before retrying.'
        );
      } else {
        setError(errorText(e));
      }
    } finally {
      sendingLock.current = false;

      if (active.current) {
        setSending(false);
      }
    }
  };

  if (!config?.open || !settings) {
    return null;
  }

  const color = settings.brand_color;

  if (!open) {
    return (
      <div className="bw-bubble-wrap">
        <button
          ref={bubble}
          className="bw-bubble"
          style={{
            backgroundColor: color,
            color: contrastColor(color),
          }}
          aria-label="Open chat"
          aria-expanded={false}
          onClick={() => {
            opened.current = true;

            setOpen(true);

            post('bellbee:open');

            wake.current();
          }}
        >
          <WidgetIcon
            src={settings.icon_url}
          />
        </button>
      </div>
    );
  }

  const disabled =
    !tokenReady ||
    !historyReady ||
    unavailable ||
    paused ||
    sending ||
    showForm;

  const shownPending =
    pending.filter(
      row =>
        !messages.some(
          item =>
            item.id === row.message_id
        )
    );

  return (
    <main
      className="bw-window"
      aria-label="Website chat"
    >
      <header
        className="bw-header"
        style={{
          backgroundColor: color,
          color: contrastColor(color),
        }}
      >
        <div className="bw-avatar">
          <WidgetIcon
            src={settings.icon_url}
            size={22}
          />
        </div>

        <div>
          <strong>Chat with us</strong>

          {settings.expected_reply_time && (
            <small>
              {settings.expected_reply_time}
            </small>
          )}
        </div>

        <button
          aria-label="Close chat"
          onClick={close}
        >
          <X size={22} />
        </button>
      </header>

      <section
        className="bw-messages"
        aria-live="polite"
        aria-relevant="additions text"
      >
        <div className="bw-greeting">
          {settings.greeting}
        </div>

        {!historyReady &&
          !unavailable && (
            <p className="bw-connection-message">
              {historyError ||
                'Connecting…'}
            </p>
          )}

        {showForm && !unavailable ? (
          <form
            className="bw-prechat-form"
            onSubmit={startConversation}
            noValidate
          >
            <h2>Before we get started</h2>

            <p>
              Please share your details
              to start the conversation.
            </p>

            {CONTACT_FIELDS
              .filter(
                field =>
                  modes[field.key] !== 'off'
              )
              .map(field => (
                <label key={field.key}>
                  <span>
                    {field.label}

                    {modes[field.key] ===
                    'required' ? (
                      <b className="bw-required">
                        {' '}*
                      </b>
                    ) : (
                      <small>
                        {' '}(Optional)
                      </small>
                    )}
                  </span>

                  <input
                    type={field.type}
                    autoComplete={
                      field.autoComplete
                    }
                    placeholder={
                      field.placeholder
                    }
                    required={
                      modes[field.key] ===
                      'required'
                    }
                    maxLength={
                      field.key === 'name'
                        ? 80
                        : undefined
                    }
                    value={contact[field.key]}
                    aria-invalid={
                      Boolean(
                        contactErrors[field.key]
                      )
                    }
                    onChange={e => {
                      setContact(old => ({
                        ...old,
                        [field.key]:
                          e.target.value,
                      }));

                      setContactErrors(old => ({
                        ...old,
                        [field.key]: '',
                      }));
                    }}
                  />

                  {contactErrors[field.key] && (
                    <small
                      className="bw-field-error"
                      role="alert"
                    >
                      {contactErrors[field.key]}
                    </small>
                  )}
                </label>
              ))}

            <button
              className="bw-start-button"
              disabled={
                unavailable ||
                !tokenReady
              }
            >
              Start Conversation
            </button>

            <small>
              Your details are submitted
              with your first message.
            </small>
          </form>
        ) : (
          <>
            {historyReady &&
              !messages.length &&
              !pending.length &&
              !unavailable && (
                <div className="bw-quick">
                  {settings.quick_replies?.map(
                    reply => (
                      <button
                        key={reply}
                        disabled={disabled}
                        onClick={() =>
                          send(reply)
                        }
                      >
                        {reply}
                      </button>
                    )
                  )}
                </div>
              )}

            {messages.map(message => (
              <article
                key={message.id}
                className={`bw-message ${
                  message.role === 'visitor'
                    ? 'bw-visitor'
                    : 'bw-answer'
                }`}
              >
                {message.role === 'agent' && (
                  <small>Team</small>
                )}

                <div>{message.text}</div>

                {message.images?.map(
                  (image, index) => (
                    <img
                      key={`${image.product_id}-${index}`}
                      src={image.url}
                      alt="Product"
                      loading="lazy"
                    />
                  )
                )}
              </article>
            ))}

            {shownPending.map(row => (
              <article
                key={row.localId}
                className="bw-message bw-visitor"
              >
                <div>{row.text}</div>

                <small>
                  {row.state === 'sending'
                    ? 'Sending…'
                    : row.state === 'failed'
                      ? 'Not sent'
                      : 'Sent'}
                </small>

                {row.state === 'failed' && (
                  <button
                    disabled={disabled}
                    onClick={() =>
                      send(row.text, row)
                    }
                  >
                    Retry
                  </button>
                )}
              </article>
            ))}

            {typing && (
              <small>
                Assistant is typing…
              </small>
            )}

            {closed && (
              <small>
                This conversation was closed.
                Send a message to start a new one.
              </small>
            )}

            {historyReady &&
              historyError && (
                <small role="status">
                  {historyError}
                </small>
              )}

            <div ref={bottom} />
          </>
        )}
      </section>

      {error && (
        <div
          className="bw-error"
          role="alert"
        >
          {error}
        </div>
      )}

      {paused && (
        <div className="bw-error">
          Please wait before sending again.
        </div>
      )}

      {!showForm && historyReady && (
        <form
          className="bw-compose"
          onSubmit={e => {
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
            disabled={
              unavailable ||
              !tokenReady
            }
            onChange={e =>
              setText(e.target.value)
            }
          />

          <button
            aria-label="Send message"
            disabled={
              disabled ||
              !text.trim()
            }
          >
            <Send size={19} />
          </button>
        </form>
      )}

      <footer>Powered by Bellbee AI</footer>
    </main>
  );
}