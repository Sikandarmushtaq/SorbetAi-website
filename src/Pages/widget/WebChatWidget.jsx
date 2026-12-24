import useVisitorTyping from "../../utils/useVisitorTyping";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  MessageCircle,
  Send,
  X,
  Clock3,
  UserRound,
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
  validHex,
} from '../../utils/widgetPrechat';

import {
  API_ORIGIN,
} from '../../services/apiConfig';

import CommerceMessageBlocks
  from '../../components/dashboard/common/CommerceMessageBlocks';

import WidgetTurnstile from './WidgetTurnstile';

import './WebChatWidget.css';
import './WidgetPrechat.css';
import './WidgetReadiness.css';

/* ==========================================
   PUBLIC WIDGET CONFIGURATION
   ========================================== */

const key =
  new URLSearchParams(
    window.location.search
  ).get('key') || '';

const FRAME_EMBEDDED =
  window.parent !== window;

const NORMAL_POLL = 3000;

const HANDOVER_POLL = 2000;

const HIDDEN_POLL = 17000;

const PAGE_SIZE = 50;

const RATE_LIMIT_PAUSE = 45000;

const INITIAL_HANDOVER = {
  state: 'none',
  requested_at: null,
  accepted_at: null,
  agent: null,
  can_cancel: false,
  live_handover_available: false,
  markers: [],
};

const TERMINAL_REASONS = [
  'disabled',
  'disconnected',
  'key_revoked',
  'origin_revoked',
];

const SUPPORTED_EVENTS = [
  'bellbee:token',
  'bellbee:challenge',
  'bellbee:closed',
  'bellbee:unavailable',
];

/* ==========================================
   LOADER COMMUNICATION
   ========================================== */

function post(type, origin = '*') {
  if (!FRAME_EMBEDDED) return;

  window.parent.postMessage(
    { type },
    origin
  );
}

const delay = ms =>
  new Promise(resolve =>
    setTimeout(resolve, ms)
  );

const pauseFor = count =>
  [5000, 10000, 30000][
    Math.min(count, 2)
  ];

const errorText = error =>
  error?.errors
    ?.map?.(item => item.message)
    .filter(Boolean)
    .join(' · ') ||
  error?.message ||
  'Connection failed.';

function unavailableError(error) {
  return (
    error?.code ===
      'WEBCHAT_409_UNAVAILABLE' ||

    [403, 404].includes(error?.status)
  );
}

/* ==========================================
   SAFE IMAGE URL
   ========================================== */

function safeImageUrl(value) {
  if (
    typeof value !== 'string' ||
    !value.trim()
  ) {
    return '';
  }

  try {
    const parsed = new URL(
      value,
      API_ORIGIN
    );

    return (
      ['http:', 'https:']
        .includes(parsed.protocol) &&

      !parsed.username &&
      !parsed.password
    )
      ? parsed.href
      : '';
  } catch {
    return '';
  }
}

/* ==========================================
   WIDGET ICON
   ========================================== */

function WidgetIcon({
  src,
  size = 26,
}) {
  const [failed, setFailed] =
    useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const image = safeImageUrl(src);

  return image && !failed ? (
    <img
      src={image}
      alt=""
      onError={() => setFailed(true)}
    />
  ) : (
    <MessageCircle size={size} />
  );
}

/* ==========================================
   MESSAGE DEDUPLICATION
   ========================================== */

function mergeMessages(old, incoming) {
  const rows = new Map();

  [...old, ...incoming]
    .forEach(message => {
      if (message?.id) {
        rows.set(
          message.id,
          message
        );
      }
    });

  return [...rows.values()].sort(
    (a, b) =>
      Number(a.seq) -
      Number(b.seq)
  );
}

/* ==========================================
   HANDOVER STATE NORMALIZATION
   ========================================== */

function normalizeHandover(value) {
  if (
    !value ||
    !['none', 'waiting', 'connected']
      .includes(value.state)
  ) {
    return null;
  }

  const markers =
    Array.isArray(value.markers)
      ? value.markers
      : [];

  const seen = new Map();

  markers.forEach(marker => {
    if (
      marker?.type &&
      marker.at
    ) {
      seen.set(
        `${marker.type}:${marker.at}`,
        marker
      );
    }
  });

  return {
    state:
      value.state,

    requested_at:
      value.requested_at || null,

    accepted_at:
      value.accepted_at || null,

    agent:
      value.agent &&
      typeof value.agent.first_name === 'string'
        ? {
            first_name:
              value.agent.first_name,
          }
        : null,

    can_cancel:
      value.can_cancel === true,

    live_handover_available:
      value.live_handover_available === true,

    markers:
      [...seen.values()],
  };
}

/* ==========================================
   HANDOVER TIMELINE COPY
   ========================================== */

function markerText(marker) {
  switch (marker.type) {
    case 'requested':
      return 'You requested a team member.';

    case 'accepted':
      return `${
        marker.agent_first_name ||
        'A team member'
      } joined the chat.`;

    case 'released':
      return 'The team member left. The assistant is back to help.';

    case 'cancelled':
      return 'You cancelled the request. The assistant is back to help.';

    case 'timeout':
      return 'No team member is available right now. The assistant will continue helping.';

    case 'idle_release':
      return 'The team member is no longer active. The assistant is back to help.';

    case 'visitor_left':
      return 'You ended the chat with the team. The assistant is back to help.';

    default:
      return null;
  }
}

/* ==========================================
   HANDOVER MARKERS ARE NOT MESSAGES
   ========================================== */

function groupMarkers(markers, messages) {
  const groups = new Map();

  for (const marker of markers || []) {
    if (!markerText(marker)) {
      continue;
    }

    const seq =
      Number(marker.at_seq || 0);

    let target = null;

    for (const message of messages) {
      if (
        seq > 0 &&
        Number(message.seq) <= seq
      ) {
        target = message.id;
      }
    }

    if (!groups.has(target)) {
      groups.set(target, []);
    }

    groups.get(target).push(marker);
  }

  return groups;
}

/* ==========================================
   CENTERED TIMELINE MARKERS
   ========================================== */

function HandoverMarkers({ markers }) {
  if (!markers?.length) {
    return null;
  }

  return (
    <div className="bw-handover-markers">

      {markers.map(marker => {
        const time =
          new Date(marker.at);

        return (
          <div
            className="bw-handover-marker"
            key={`${marker.type}:${marker.at}`}
          >
            <MessageCircle size={12} />

            <div>
              <span>
                {markerText(marker)}
              </span>

              {!Number.isNaN(
                time.getTime()
              ) && (
                <small>
                  {time.toLocaleTimeString(
                    undefined,
                    {
                      hour: 'numeric',
                      minute: '2-digit',
                    }
                  )}
                </small>
              )}
            </div>
          </div>
        );
      })}

    </div>
  );
}

/* ==========================================
   MAIN WEBSITE CHAT WIDGET
   ========================================== */

export default function WebChatWidget() {

  /* CONFIGURATION */

  const [config, setConfig] =
    useState(null);

  const [open, setOpen] =
    useState(false);

  const [unavailable, setUnavailable] =
    useState(false);

  /* VISITOR SESSION */

  const [tokenReady, setTokenReady] =
    useState(false);

  const [historyReady, setHistoryReady] =
    useState(false);

  const [hasHistory, setHasHistory] =
    useState(false);

  /* SECURITY CHALLENGE */

  const [challenge, setChallenge] =
    useState(null);

  const challengeCounter =
    useRef(0);

  const parentOrigin =
    useRef('');

  /* CHAT STATE */

  const [messages, setMessages] =
    useState([]);

  const [pending, setPending] =
    useState([]);

  const [text, setText] =
    useState('');

  const [closed, setClosed] =
    useState(false);

  const [sending, setSending] =
    useState(false);

  const [paused, setPaused] =
    useState(false);

  const [waitingForReply, setWaitingForReply] =
    useState(false);

  /* ERROR STATES */

  const [error, setError] =
    useState('');

  const [historyError, setHistoryError] =
    useState('');

  /* PRE-CHAT FORM */

  const [contact, setContact] =
    useState(EMPTY_CONTACT);

  const [contactErrors, setContactErrors] =
    useState({});

  const [formComplete, setFormComplete] =
    useState(false);

  const [forceContact, setForceContact] =
    useState(false);

  /* HUMAN HANDOVER */

  const [handover, setHandover] =
    useState(null);

  const [staffTyping, setStaffTyping] =
    useState(false);

  const [cancelling, setCancelling] =
    useState(false);

  const [confirmCancel, setConfirmCancel] =
    useState(false);

  /* INTERNAL REQUEST STATE */

  const token = useRef('');

  const cursor = useRef(0);

  const conversation = useRef(null);

  const epoch = useRef(0);

  const active = useRef(false);

  const blocked = useRef(false);

  const opened = useRef(false);

  const operationLock = useRef(false);

  const pauseUntil = useRef(0);

  const tokenRequested = useRef(false);

  const handoverRef =
    useRef(INITIAL_HANDOVER);

  const operationController =
    useRef(null);

  const pollingController =
    useRef(null);

  const typingTimer = useRef(null);
  const staffExpiry = useRef(null);
  const visitorTyping = useVisitorTyping({
    key, enabled: open && tokenReady && historyReady && !closed && !unavailable,
    getToken: () => token.current,
    renew: previous => refreshToken(previous),
  });
  useEffect(() => () => clearTimeout(staffExpiry.current), []);

  const input = useRef(null);

  const bubble = useRef(null);

  const bottom = useRef(null);

  const wake = useRef(() => {});

  /* ==========================================
     DERIVED PRE-CHAT CONFIGURATION
     ========================================== */

  const settings =
    config?.widget;

  const modes =
    normalizePrechat(
      settings?.prechat_fields
    );

  const hasForm =
    hasPrechatFields(modes);

  const showForm =
    historyReady &&

    hasForm &&

    (
      !hasHistory ||
      forceContact
    ) &&

    !formComplete;

  const mode =
    handover?.state || 'none';

  const humanActive =
    mode === 'connected';

  const humanWaiting =
    mode === 'waiting';

  const agentName =
    handover?.agent?.first_name ||
    'a team member';

  const handoverAvailable =
    mode === 'none' &&

    (
      handover
        ? handover.live_handover_available
        : config?.live_handover_available === true
    );

  /* ==========================================
     AUTHORITATIVE HANDOVER STATE
     ========================================== */

  const applyHandover = useCallback(value => {
    const next =
      normalizeHandover(value);

    if (!next) {
      return;
    }

    if (
      handoverRef.current.state !==
      next.state
    ) {
      setConfirmCancel(false);
    }

    handoverRef.current = next;

    setHandover(next);

    if (next.state !== 'none') {
      clearTimeout(
        typingTimer.current
      );

      setWaitingForReply(false);
    }

    if (next.state !== 'connected') {
      setStaffTyping(false);
    }
  }, []);

  const resetHandover = useCallback(() => {
    handoverRef.current =
      INITIAL_HANDOVER;

    setHandover(null);

    setStaffTyping(false);

    setConfirmCancel(false);

    clearTimeout(
      typingTimer.current
    );

    setWaitingForReply(false);
  }, []);

  /* ==========================================
     DISABLED / REVOKED WIDGET CLEANUP

     Stop all API activity and hide the
     iframe content immediately.

     Parent loader removes the actual iframe.
     ========================================== */

  const disable = useCallback(() => {
    blocked.current = true;

    epoch.current += 1;

    token.current = '';

    tokenRequested.current = false;

    pollingController.current?.abort();

    operationController.current?.abort();

    clearTimeout(
      typingTimer.current
    );

    cursor.current = 0;

    conversation.current = null;

    opened.current = false;

    setOpen(false);
    setTokenReady(false);
    setUnavailable(true);
    setHistoryReady(false);
    setHasHistory(false);

    setChallenge(null);

    setMessages([]);
    setPending([]);
    setText('');

    setContact(EMPTY_CONTACT);

    setContactErrors({});

    setFormComplete(false);

    setForceContact(false);

    setWaitingForReply(false);

    setStaffTyping(false);

    setPaused(false);

    setConfirmCancel(false);

    resetHandover();

  }, [resetHandover]);

  /* ==========================================
     TOKEN REQUEST AND RENEWAL
     ========================================== */

  const requestToken = useCallback(previous => {
    if (
      blocked.current ||
      !active.current
    ) {
      return;
    }

    if (
      token.current &&
      token.current !== previous
    ) {
      return;
    }

    token.current = '';

    setTokenReady(false);

    if (!tokenRequested.current) {
      tokenRequested.current = true;

      post(
        'bellbee:need-token',

        parentOrigin.current || '*'
      );
    }
  }, []);

  async function refreshToken(previous) {
    if (
      token.current &&
      token.current !== previous
    ) {
      return token.current;
    }

    requestToken(previous);

    for (
      let attempt = 0;
      attempt < 80;
      attempt++
    ) {
      if (
        blocked.current ||
        !active.current
      ) {
        break;
      }

      if (
        token.current &&
        token.current !== previous
      ) {
        return token.current;
      }

      await delay(250);
    }

    tokenRequested.current = false;

    throw new Error(
      'The chat is reconnecting. Please retry.'
    );
  }

  /* ==========================================
     LOADER MESSAGE HANDLING
     ========================================== */

  useEffect(() => {
    if (
      !FRAME_EMBEDDED ||
      !key
    ) {
      return undefined;
    }

    active.current = true;

    const controller =
      new AbortController();

    const currentTypingTimer = typingTimer.current;

    const receive = event => {
      if (
        !active.current ||
        event.source !== window.parent ||
        blocked.current
      ) {
        return;
      }

      const data = event.data;

      if (
        !SUPPORTED_EVENTS.includes(
          data?.type
        )
      ) {
        return;
      }

      /*
       * Pin the actual loader origin.
       * The visitor's website domain is
       * different for each business.
       */

      if (
        parentOrigin.current &&
        parentOrigin.current !== event.origin
      ) {
        return;
      }

      if (
        !parentOrigin.current &&
        /^https?:\/\//i.test(event.origin)
      ) {
        parentOrigin.current =
          event.origin;
      }

      /* VISITOR TOKEN */

      if (
        data.type === 'bellbee:token' &&
        typeof data.token === 'string' &&
        data.token
      ) {
        token.current =
          data.token;

        tokenRequested.current = false;

        setTokenReady(true);

        setChallenge(null);

        setError('');

        setHistoryError('');

        wake.current();

        return;
      }

      /* CLOUDFLARE TURNSTILE */

      if (
        data.type === 'bellbee:challenge'
      ) {
        if (
          typeof data.site_key !== 'string' ||
          !data.site_key ||
          !parentOrigin.current
        ) {
          setError(
            'Security verification could not be initialized.'
          );

          return;
        }

        token.current = '';

        setTokenReady(false);

        setHistoryReady(false);

        epoch.current += 1;

        pollingController.current?.abort();

        operationController.current?.abort();

        setPending(previous =>
          previous.map(row =>
            row.state === 'sending'
              ? {
                  ...row,
                  state: 'failed',
                }
              : row
          )
        );

        setChallenge({
          siteKey: data.site_key,

          origin:
            parentOrigin.current,

          nonce:
            ++challengeCounter.current,
        });

        setError('');

        return;
      }

      /* PARENT REQUESTED CLOSE */

      if (
        data.type === 'bellbee:closed'
      ) {
        opened.current = false;

        setOpen(false);

        setConfirmCancel(false);

        requestAnimationFrame(() =>
          bubble.current?.focus()
        );

        return;
      }

      /* UNAVAILABLE WIDGET */

      if (
        data.type === 'bellbee:unavailable'
      ) {
        if (
          TERMINAL_REASONS.includes(
            data.reason
          )
        ) {
          disable();
        } else {
          token.current = '';

          tokenRequested.current = false;

          setTokenReady(false);

          setError(
            'Connecting… Please wait for the chat service.'
          );
        }
      }
    };

    window.addEventListener(
      'message',
      receive
    );

    post('bellbee:ready');

    /* LOAD PUBLIC CONFIG */

    api.config(
      key,
      controller.signal
    )

      .then(data => {
        if (
          controller.signal.aborted ||
          blocked.current
        ) {
          return;
        }

        if (data?.open !== true) {
          disable();
          return;
        }

        if (!data.widget) {
          throw new Error(
            'Invalid widget configuration response.'
          );
        }

        setConfig(data);
      })

      .catch(failure => {
        if (
          controller.signal.aborted
        ) {
          return;
        }

        if (
          unavailableError(failure)
        ) {
          disable();
        } else {
          setError(
            errorText(failure)
          );
        }
      });

    return () => {
      active.current = false;

      epoch.current += 1;

      controller.abort();

      pollingController.current?.abort();

      operationController.current?.abort();

      clearTimeout(currentTypingTimer);

      token.current = '';

      window.removeEventListener(
        'message',
        receive
      );
    };

  }, [disable]);

  /* ==========================================
     OPEN / CLOSE CHAT WINDOW
     ========================================== */

  const close = useCallback(() => {
    opened.current = false;

    setOpen(false);

    setConfirmCancel(false);

    post(
      'bellbee:close',

      parentOrigin.current || '*'
    );

    requestAnimationFrame(() =>
      bubble.current?.focus()
    );

    wake.current();
  }, []);

  useEffect(() => {
    if (!open) return undefined;

    const onKey = event => {
      if (event.key === 'Escape') {
        event.preventDefault();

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
      !showForm &&
      !challenge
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
    challenge,
    close,
  ]);

  /* ==========================================
     SCROLL TO LATEST CHAT CONTENT
     ========================================== */

  useEffect(() => {
    if (
      open &&
      !showForm &&
      !challenge
    ) {
      bottom.current?.scrollIntoView({
        block: 'end',
      });
    }
  }, [
    messages,
    pending,
    staffTyping,
    open,
    showForm,
    challenge,
    mode,
  ]);

  /* ==========================================
     RATE-LIMIT HANDLING
     ========================================== */

  const pause = () => {
    pauseUntil.current =
      Date.now() +
      RATE_LIMIT_PAUSE;

    setPaused(true);

    wake.current();
  };

  /* ==========================================
     MESSAGE POLLING

     Normal chat: 3 seconds
     Waiting/connected: 2 seconds

     Every poll updates handover state,
     even if there are zero new messages.
     ========================================== */

  useEffect(() => {
    if (
      !tokenReady ||
      unavailable ||
      challenge
    ) {
      return undefined;
    }

    let stopped = false;

    let timer;

    let running = false;

    let wakeAgain = false;

    let failures = 0;

    const controller =
      new AbortController();

    pollingController.current =
      controller;

    const schedule = ms => {
      clearTimeout(timer);

      if (
        !stopped &&
        !blocked.current
      ) {
        timer =
          setTimeout(poll, ms);
      }
    };

    const currentInterval = () => {
      if (
        document.visibilityState !== 'visible'
      ) {
        return HIDDEN_POLL;
      }

      return [
        'waiting',
        'connected',
      ].includes(
        handoverRef.current.state
      )
        ? HANDOVER_POLL
        : NORMAL_POLL;
    };

    async function poll() {
      if (
        stopped ||
        running ||
        blocked.current ||
        !token.current
      ) {
        return;
      }

      if (operationLock.current) {
        schedule(250);
        return;
      }

      if (
        Date.now() <
        pauseUntil.current
      ) {
        schedule(
          pauseUntil.current -
          Date.now()
        );

        return;
      }

      setPaused(false);

      running = true;

      const before =
        epoch.current;

      const used =
        token.current;

      let interval =
        currentInterval();

      try {
        const data =
          await api.messages(
            key,

            used,

            cursor.current,

            controller.signal
          );

        if (
          stopped ||
          blocked.current ||
          controller.signal.aborted ||
          before !== epoch.current
        ) {
          return;
        }

        if (
          !Array.isArray(data?.items) ||
          !Number.isInteger(
            data.next_after_seq
          ) ||
          data.next_after_seq < 0
        ) {
          throw new Error(
            'Invalid conversation history.'
          );
        }

        /*
         * When the backend starts a new
         * conversation, clear the old cursor
         * and refetch from sequence zero.
         */

        if (
          conversation.current &&
          data.conversation_id !==
            conversation.current
        ) {
          conversation.current =
            data.conversation_id || null;

          cursor.current = 0;

          setMessages([]);

          setPending([]);

          setHistoryReady(false);

          setHasHistory(
            Boolean(data.conversation_id)
          );

          setClosed(false);

          resetHandover();

          interval = 0;

          return;
        }

        conversation.current =
          data.conversation_id || null;

        const items =
          data.items;

        cursor.current =
          data.next_after_seq;

        setHasHistory(
          Boolean(
            data.conversation_id ||
            items.length
          )
        );

        setHistoryError('');

        setClosed(
          data.status === 'closed'
        );

        /*
         * Do not gate handover updates
         * on the message count.
         */

        applyHandover(data.handover);

        clearTimeout(staffExpiry.current);
        const typingUntil = Date.parse(data.staff_typing_until || '');
        const staffActive = data.staff_typing === true && typingUntil > Date.now() && data.status !== 'closed';
        setStaffTyping(staffActive);
        if (staffActive) staffExpiry.current = setTimeout(() => setStaffTyping(false),
          Math.min(6000, typingUntil - Date.now()));
        setWaitingForReply(data.ai_typing === true && data.status !== 'closed' && handoverRef.current.state === 'none');

        setMessages(previous =>
          mergeMessages(
            previous,
            items
          )
        );

        setPending(previous =>
          previous.filter(row =>
            !items.some(
              item =>
                item.id ===
                row.message_id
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

          setWaitingForReply(false);
        }

        failures = 0;

        if (
          items.length === PAGE_SIZE
        ) {
          /*
           * Fetch the next history page
           * without waiting for the interval.
           */

          interval = 0;
        } else {
          setHistoryReady(true);

          interval =
            currentInterval();
        }

      } catch (failure) {
        if (
          stopped ||
          controller.signal.aborted ||
          before !== epoch.current
        ) {
          return;
        }

        if (failure.status === 401) {
          requestToken(used);

          interval = 5000;

        } else if (
          unavailableError(failure)
        ) {
          disable();

        } else if (
          failure.status === 429
        ) {
          pauseUntil.current =
            Date.now() +
            RATE_LIMIT_PAUSE;

          setPaused(true);

          interval =
            RATE_LIMIT_PAUSE;

        } else {
          interval =
            pauseFor(failures++);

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
          schedule(
            wakeAgain
              ? 0
              : interval
          );

          wakeAgain = false;
        }
      }
    }

    const trigger = () => {
      if (running) {
        wakeAgain = true;
      } else {
        schedule(0);
      }
    };

    wake.current = trigger;

    document.addEventListener(
      'visibilitychange',
      trigger
    );

    window.addEventListener(
      'online',
      trigger
    );

    schedule(0);

    return () => {
      stopped = true;

      clearTimeout(timer);

      controller.abort();

      document.removeEventListener(
        'visibilitychange',
        trigger
      );

      window.removeEventListener(
        'online',
        trigger
      );

      if (
        pollingController.current ===
        controller
      ) {
        pollingController.current = null;
      }

      wake.current = () => {};
    };

  }, [
    tokenReady,
    unavailable,
    challenge,
    applyHandover,
    resetHandover,
    requestToken,
    disable,
  ]);

  /* ==========================================
     PRE-CHAT VALIDATION
     ========================================== */

  const startConversation = event => {
    event.preventDefault();

    const validation =
      validateContact(
        contact,
        modes
      );

    setContactErrors(
      validation.errors
    );

    if (!validation.valid) {
      return;
    }

    setFormComplete(true);

    setError('');
  };

  /* ==========================================
     SEND VISITOR MESSAGE

     Each message uses one idempotency key.
     Retries reuse the original key.
     ========================================== */

  const send = async (
    value,
    existing = null
  ) => {
    const clean =
      String(value || '').trim();

    if (
      !clean ||
      clean.length > 2000 ||
      operationLock.current ||
      !token.current ||
      !historyReady ||
      showForm ||
      challenge ||
      blocked.current ||
      Date.now() < pauseUntil.current
    ) {
      return;
    }

    visitorTyping.stop();
    let payloadContact =
      existing?.contact;

    const needsContact =
      (
        !conversation.current ||
        forceContact
      ) &&
      hasForm;

    if (
      needsContact &&
      !existing
    ) {
      const validation =
        validateContact(
          contact,
          modes
        );

      if (!validation.valid) {
        setContactErrors(
          validation.errors
        );

        setFormComplete(false);

        return;
      }

      payloadContact =
        validation.contact;
    }

    const localId =
      existing?.localId ||
      crypto.randomUUID();

    operationLock.current = true;

    epoch.current += 1;

    setSending(true);

    setError('');

    const controller =
      new AbortController();

    operationController.current =
      controller;

    const isCurrent = () =>
      active.current &&
      !blocked.current &&
      !controller.signal.aborted;

    setPending(previous => [
      ...previous.filter(
        row =>
          row.localId !== localId
      ),

      {
        localId,

        text: clean,

        contact:
          payloadContact,

        state: 'sending',
      },
    ]);

    if (!existing) {
      setText('');
    }

    let refreshed = false;

    try {
      let result;

      for (
        let attempt = 0;
        attempt < 3;
        attempt++
      ) {
        if (!isCurrent()) {
          return;
        }

        const used =
          token.current;

        try {
          result =
            await api.send(
              key,

              used,

              clean,

              localId,

              controller.signal,

              payloadContact
            );

          break;

        } catch (failure) {
          if (!isCurrent()) {
            return;
          }

          if (
            failure.status === 401 &&
            !refreshed
          ) {
            refreshed = true;

            await refreshToken(used);

            attempt -= 1;

            continue;
          }

          if (
            (
              failure.status === 0 ||
              failure.status >= 500
            ) &&

            attempt < 2
          ) {
            await delay(
              pauseFor(attempt)
            );

            continue;
          }

          throw failure;
        }
      }

      if (!isCurrent()) {
        return;
      }

      if (
        !result?.message_id ||
        !result.conversation_id
      ) {
        throw new Error(
          'Message acceptance was not confirmed. Retry safely.'
        );
      }

      if (
        conversation.current !==
        result.conversation_id
      ) {
        conversation.current =
          result.conversation_id;

        cursor.current = 0;

        setMessages([]);

        setPending(previous =>
          previous.filter(
            row =>
              row.localId === localId
          )
        );

        resetHandover();
      }

      setHasHistory(true);

      setFormComplete(true);

      setForceContact(false);

      setClosed(false);

      setContactErrors({});

      setContact(EMPTY_CONTACT);

      setPending(previous =>
        previous.map(row =>
          row.localId === localId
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

    } catch (failure) {
      if (!isCurrent()) {
        return;
      }

      const errors =
        contactErrorsFromApi(failure);

      if (
        failure.status === 422 &&

        (
          failure.code ===
            'WEBCHAT_422_CONTACT' ||

          Object.keys(errors).length
        )
      ) {
        setContactErrors(errors);

        setForceContact(true);

        setFormComplete(false);

        setText(clean);

        setPending(previous =>
          previous.filter(
            row =>
              row.localId !== localId
          )
        );

        setError(
          'Please review your contact details.'
        );

        return;
      }

      setPending(previous =>
        previous.map(row =>
          row.localId === localId
            ? {
                ...row,
                state: 'failed',
              }
            : row
        )
      );

      if (
        unavailableError(failure)
      ) {
        disable();

      } else if (
        failure.status === 429
      ) {
        pause();

        setError(
          'Too many messages. Please wait before retrying.'
        );

      } else {
        setError(
          errorText(failure)
        );
      }

    } finally {
      operationLock.current = false;

      epoch.current += 1;

      if (
        operationController.current ===
        controller
      ) {
        operationController.current = null;
      }

      if (active.current) {
        setSending(false);

        wake.current();
      }
    }
  };

  /* ==========================================
     CANCEL / END HUMAN HANDOVER
     ========================================== */

  const cancelHandover = async () => {
    if (
      operationLock.current ||
      !token.current ||
      blocked.current ||
      !handoverRef.current.can_cancel ||
      handoverRef.current.state === 'none'
    ) {
      return;
    }

    if (
      Date.now() <
      pauseUntil.current
    ) {
      return;
    }

    operationLock.current = true;

    epoch.current += 1;

    setCancelling(true);

    setError('');

    const controller =
      new AbortController();

    operationController.current =
      controller;

    const currentConversation =
      conversation.current;

    const isCurrent = () =>
      active.current &&
      !blocked.current &&
      !controller.signal.aborted;

    try {
      let result;

      const used =
        token.current;

      try {
        result =
          await api.cancelHandover(
            key,
            used,
            controller.signal
          );

      } catch (failure) {
        if (
          failure.status !== 401
        ) {
          throw failure;
        }

        const renewed =
          await refreshToken(used);

        if (!isCurrent()) {
          return;
        }

        result =
          await api.cancelHandover(
            key,
            renewed,
            controller.signal
          );
      }

      if (!isCurrent()) {
        return;
      }

      if (
        result?.conversation_id !==
        currentConversation ||

        result.handover?.state !== 'none'
      ) {
        throw new Error(
          'The updated handover state could not be verified. Refreshing conversation.'
        );
      }

      applyHandover(
        result.handover
      );

      setClosed(
        result.status === 'closed'
      );

      setConfirmCancel(false);

    } catch (failure) {
      if (!isCurrent()) {
        return;
      }

      const reason =
        failure.errors?.[0]?.message;

      if (
        failure.code ===
        'WEBCHAT_409_HANDOVER'
      ) {

        if (
          reason ===
          'handover_not_active'
        ) {
          /*
           * Another action or timeout won
           * the race. Poll latest state.
           */

          setConfirmCancel(false);

        } else if (
          reason ===
          'handover_cancel_unsupported'
        ) {
          applyHandover({
            ...handoverRef.current,

            can_cancel: false,
          });

          setConfirmCancel(false);

        } else if (
          [
            'endpoint_unavailable',
            'ai_disabled',
          ].includes(reason)
        ) {
          setError(
            "Couldn't end the chat with the team. Please try again."
          );

        } else {
          setError(
            errorText(failure)
          );
        }

      } else if (
        unavailableError(failure)
      ) {
        disable();

      } else if (
        failure.status === 429
      ) {
        pause();

        setError(
          'Please wait before trying again.'
        );

      } else {
        setError(
          errorText(failure)
        );
      }

    } finally {
      operationLock.current = false;

      epoch.current += 1;

      if (
        operationController.current ===
        controller
      ) {
        operationController.current = null;
      }

      if (active.current) {
        setCancelling(false);

        wake.current();
      }
    }
  };

  /* ==========================================
     MESSAGE TIMELINE
     ========================================== */

  const markerGroups =
    useMemo(
      () =>
        groupMarkers(
          handover?.markers || [],
          messages
        ),

      [
        handover,
        messages,
      ]
    );

  const shownPending =
    pending.filter(row =>
      !messages.some(
        message =>
          message.id === row.message_id
      )
    );

  const latestMessageId =
    messages[
      messages.length - 1
    ]?.id;

  const disabled =
    !tokenReady ||
    !historyReady ||
    unavailable ||
    paused ||
    sending ||
    cancelling ||
    showForm ||
    Boolean(challenge);

  /* ==========================================
     TERMINAL VISIBILITY STATE
     ========================================== */

  if (
    !FRAME_EMBEDDED ||
    unavailable ||
    config?.open !== true ||
    !settings
  ) {
    return null;
  }

  const color =
    validHex(settings.brand_color)
      ? settings.brand_color
      : '#10372a';

  /* ==========================================
     CLOSED CHAT BUBBLE
     ========================================== */

  if (!open) {
    return (
      <div className="bw-bubble-wrap">
        <button
          type="button"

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

            post(
              'bellbee:open',

              parentOrigin.current || '*'
            );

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

  /* ==========================================
     VERIFY CHALLENGE SITE KEY
     ========================================== */

  const validChallenge =
    challenge &&

    typeof config.turnstile_site_key ===
      'string' &&

    config.turnstile_site_key ===
      challenge.siteKey;

  /* ==========================================
     MAIN CHAT WINDOW
     ========================================== */

  return (
    <main
      className="bw-window"

      aria-label="Website chat"

      style={{
        '--widget-brand-color': color,
        '--widget-brand-text':
          contrastColor(color),
      }}
    >

      {/* HEADER */}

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
          <strong>
            Chat with us
          </strong>

          {humanActive ? (
            <small>
              Chatting with {agentName}
            </small>
          ) : humanWaiting ? (
            <small>
              Waiting for a team member…
            </small>
          ) : settings.expected_reply_time ? (
            <small>
              {settings.expected_reply_time}
            </small>
          ) : null}
        </div>

        <button
          type="button"

          aria-label="Close chat"

          onClick={close}
        >
          <X size={22} />
        </button>
      </header>

      {/* ======================================
          CLOUDFLARE SECURITY CHALLENGE
          ====================================== */}

      {challenge ? (

        <section className="bw-messages">

          {validChallenge ? (
            <WidgetTurnstile
              key={challenge.nonce}

              siteKey={
                challenge.siteKey
              }

              parentOrigin={
                challenge.origin
              }
            />
          ) : (
            <div
              className="bw-error"
              role="alert"
            >
              Security verification configuration
              could not be confirmed.
              Please reopen the chat.
            </div>
          )}

        </section>

      ) : (

        <>

          {/* ==================================
              HANDOVER STATUS BANNER
              ================================== */}

          {(humanWaiting || humanActive) && (

            <section
              className={`bw-handover-banner ${
                humanWaiting
                  ? 'is-waiting'
                  : 'is-connected'
              }`}

              role="status"
            >
              <div className="bw-handover-banner-title">

                {humanWaiting
                  ? <Clock3 size={19} />
                  : <UserRound size={19} />}

                <div>
                  <strong>
                    {humanWaiting

                      ? 'Waiting for a team member…'

                      : `Chatting with ${agentName}`}
                  </strong>

                  <small>
                    {humanWaiting

                      ? 'You can continue sending messages while waiting.'

                      : 'A member of our team is handling this conversation.'}
                  </small>
                </div>
              </div>

              {handover?.can_cancel === true && (

                <button
                  type="button"

                  className="bw-handover-action"

                  disabled={
                    cancelling ||
                    sending ||
                    !tokenReady ||
                    paused
                  }

                  onClick={() =>
                    setConfirmCancel(true)
                  }
                >
                  {cancelling

                    ? 'Working…'

                    : humanWaiting

                      ? 'Cancel request'

                      : 'End chat with team'}
                </button>

              )}

              {confirmCancel &&
                handover?.can_cancel && (

                  <div className="bw-handover-confirm">

                    <strong>
                      {humanWaiting
                        ? 'Cancel your request?'
                        : 'End chat with the team?'}
                    </strong>

                    <p>
                      The assistant will resume
                      when the backend confirms
                      the handover has ended.
                    </p>

                    <div>
                      <button
                        type="button"

                        disabled={cancelling}

                        onClick={() =>
                          setConfirmCancel(false)
                        }
                      >
                        Keep chatting
                      </button>

                      <button
                        type="button"

                        className="bw-confirm-primary"

                        disabled={
                          cancelling ||
                          sending ||
                          paused
                        }

                        onClick={cancelHandover}
                      >
                        {cancelling
                          ? 'Working…'
                          : 'Confirm'}
                      </button>
                    </div>

                  </div>

                )}

            </section>

          )}

          {/* ==================================
              CHAT CONTENT
              ================================== */}

          <section
            className="bw-messages"

            aria-live="polite"

            aria-relevant="additions text"
          >

            {settings.greeting && (
              <div className="bw-greeting">
                {settings.greeting}
              </div>
            )}

            {!historyReady && (
              <p className="bw-connection-message">
                {historyError ||
                  'Connecting…'}
              </p>
            )}

            {/* ================================
                PRE-CHAT FORM
                ================================ */}

            {showForm ? (

              <form
                className="bw-prechat-form"

                onSubmit={startConversation}

                noValidate
              >
                <h2>
                  Before we get started
                </h2>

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
                            : field.key === 'email'
                              ? 254
                              : 32
                        }

                        value={
                          contact[field.key]
                        }

                        aria-invalid={
                          Boolean(
                            contactErrors[field.key]
                          )
                        }

                        onChange={event => {
                          setContact(previous => ({
                            ...previous,

                            [field.key]:
                              event.target.value,
                          }));

                          setContactErrors(previous => ({
                            ...previous,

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
                  type="submit"

                  className="bw-start-button"

                  disabled={
                    !tokenReady ||
                    unavailable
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

                {/* ============================
                    INITIAL QUICK REPLIES
                    ============================ */}

                {historyReady &&
                  !messages.length &&
                  !pending.length && (

                    <div className="bw-quick">

                      {(Array.isArray(
                        settings.quick_replies
                      )

                        ? settings.quick_replies

                        : []
                      ).map((reply, index) => (

                        <button
                          type="button"

                          key={`${reply}-${index}`}

                          disabled={disabled}

                          onClick={() =>
                            send(reply)
                          }
                        >
                          {reply}
                        </button>

                      ))}

                    </div>

                  )}

                {/* ============================
                    HANDOVER MARKERS BEFORE
                    LOADED MESSAGE HISTORY
                    ============================ */}

                <HandoverMarkers
                  markers={
                    markerGroups.get(null)
                  }
                />

                {/* ============================
                    MESSAGE HISTORY + COMMERCE
                    ============================ */}

                {messages.map(message => {

                  const visitor =
                    message.role === 'visitor';

                  const blocks =
                    Array.isArray(message.blocks)

                      ? message.blocks

                      : [];

                  const hasProductBlocks =
                    blocks.some(block =>
                      [
                        'product_card',
                        'product_carousel',
                      ].includes(block?.type)
                    );

                  /*
                   * Confirm/Edit only on the latest
                   * summary, never old historical
                   * order summaries.
                   */

                  const allowOrderActions =
                    !disabled &&

                    !closed &&

                    mode === 'none' &&

                    shownPending.length === 0 &&

                    message.id === latestMessageId;

                  return (
                    <Fragment key={message.id}>

                      <article
                        className={`bw-message ${
                          visitor
                            ? 'bw-visitor'
                            : 'bw-answer'
                        } ${
                          blocks.length
                            ? 'has-commerce'
                            : ''
                        }`}
                      >

                        {message.role === 'agent' && (
                          <small>
                            Team
                          </small>
                        )}

                        {message.text && (
                          <div>
                            {message.text}
                          </div>
                        )}

                        {!visitor && blocks.length > 0 && (

                          <CommerceMessageBlocks

                            blocks={blocks}

                            mode="live"

                            allowOrderActions={
                              allowOrderActions
                            }

                            onOrderAction={action => {
                              if (
                                [
                                  'Confirm',
                                  'Edit',
                                ].includes(action)
                              ) {
                                send(action);
                              }
                            }}
                          />

                        )}

                        {/* Legacy image compatibility */}

                        {!hasProductBlocks &&
                          Array.isArray(
                            message.images
                          ) &&

                          message.images.map(
                            (image, index) => {
                              const src =
                                safeImageUrl(
                                  image.url
                                );

                              return src ? (
                                <img
                                  key={`${image.product_id}-${index}`}

                                  src={src}

                                  alt="Product"

                                  loading="lazy"

                                  referrerPolicy="no-referrer"
                                />
                              ) : null;
                            }
                          )}

                      </article>

                      <HandoverMarkers
                        markers={
                          markerGroups.get(
                            message.id
                          )
                        }
                      />

                    </Fragment>
                  );
                })}

                {/* ============================
                    OPTIMISTIC MESSAGE DISPLAY
                    ============================ */}

                {shownPending.map(row => (
                  <article
                    key={row.localId}

                    className="bw-message bw-visitor"
                  >
                    <div>
                      {row.text}
                    </div>

                    <small>
                      {row.state === 'sending'

                        ? 'Sending…'

                        : row.state === 'failed'

                          ? 'Not confirmed'

                          : 'Sent'}
                    </small>

                    {row.state === 'failed' && (
                      <button
                        type="button"

                        disabled={disabled}

                        onClick={() =>
                          send(
                            row.text,
                            row
                          )
                        }
                      >
                        Retry
                      </button>
                    )}

                  </article>
                ))}

                {/* ============================
                    HUMAN TYPING INDICATOR
                    ============================ */}

                {staffTyping && !closed && (
                  <div className="bw-typing">
                    <span className="bw-typing-dots">
                      <i />
                      <i />
                      <i />
                    </span>

                    <small>
                      Team is typing…
                    </small>
                  </div>
                )}

                {mode === 'none' &&
                  waitingForReply && (
                    <div className="bw-typing" role="status" aria-label="Assistant is typing">
                      <span className="bw-typing-dots"><i /><i /><i /></span>
                      <small>Assistant is typing…</small>
                    </div>
                  )}

                {/* ============================
                    TALK TO A PERSON
                    ============================ */}

                {historyReady &&
                  handoverAvailable &&
                  !closed &&

                  shownPending.length === 0 && (

                    <div className="bw-quick">

                      <button
                        type="button"

                        disabled={disabled}

                        onClick={() =>
                          send(
                            'I would like to talk to a person.'
                          )
                        }
                      >
                        <UserRound size={13} />

                        Talk to a person
                      </button>

                    </div>

                  )}

                {closed && (
                  <small className="bw-reply-status">
                    This conversation was closed.
                    Send a message to start a new one.
                  </small>
                )}

                {historyReady &&
                  historyError && (
                    <small
                      className="bw-reply-status"
                      role="status"
                    >
                      {historyError}
                    </small>
                  )}

                <div ref={bottom} />

              </>

            )}

          </section>

          {/* ==================================
              ERRORS AND RATE LIMITS
              ================================== */}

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
              Please wait before
              sending another message.
            </div>
          )}

          {/* ==================================
              MESSAGE COMPOSER

              Remains available during waiting
              and connected handover states.
              ================================== */}

          {!showForm && historyReady && (

            <form
              className="bw-compose"

              onSubmit={event => {
                event.preventDefault();

                send(text);
              }}
            >
              <input
                ref={input}

                aria-label="Type your message"

                placeholder={
                  humanActive
                    ? `Message ${agentName}…`
                    : 'Type your message…'
                }

                maxLength={2000}

                value={text}

                disabled={
                  unavailable ||
                  !tokenReady
                }

                onChange={event => {
                  setText(event.target.value);
                  visitorTyping.change(event.target.value);
                }}
                onBlur={visitorTyping.stop}
              />

              <button
                type="submit"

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

        </>

      )}

      <footer>
        Powered by Bellbee AI
      </footer>

    </main>
  );
}