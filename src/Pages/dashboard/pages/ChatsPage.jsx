import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useSearchParams } from 'react-router-dom';

import {
  ArrowLeft,
  Bot,
  UserRound,
  MessageCircle,
  RefreshCw,
  Search,
  Send,
  MoreVertical,
  Download,
  Trash2,
  Loader2,
  Phone,
  Mail,
  Check,
  CheckCheck,
  Clock,
  AlertCircle,
  Archive,
  RotateCcw,
  SlidersHorizontal,
  X,
  Lock,
  Paperclip,
} from 'lucide-react';

import { createChatsApi, resolveChatWorkspace } from '../../../services/dashboard/chats.api';
import ChatAttachment, { ChatSelectedFile } from '../../../components/dashboard/common/ChatAttachment';
import { fileKind, isMediaMessage, messageCaption, mergeAttachment, mediaRefreshQuery, validateStoredAttachment } from '../../../components/dashboard/common/chatMedia';
import useStaffTyping from '../../../components/dashboard/common/useStaffTyping';

import {
  useAuth,
} from '../../../context/AuthContext';

import {
  Modal,
  useNotice,
} from '../../../components/dashboard/common/DashboardUI';

import TemplateComposer from '../../../components/dashboard/common/TemplateComposer';
import { composerCapabilities, canSendMessageType, composerNotice, mergeComposerAction } from '../../../components/dashboard/common/composerCapabilities';
import './ChatsPage.css';
import './SharedInbox.css';
import './HandoverReadiness.css';

import {
  AssignmentPicker,
  HandoverContext,
  HandoverMarkers,
  groupHandoverEvents,
} from '../../../components/dashboard/common/HandoverUI';

/* ==========================================
   CONFIGURATION
========================================== */

const CHANNELS = [
  { label: 'All', value: 'all' },
  { label: 'WhatsApp', value: 'whatsapp' },
  { label: 'Website Chat', value: 'webchat' },
  { label: 'Messenger', value: 'messenger' },
  { label: 'Instagram', value: 'instagram' },
];

const CHANNEL_LABELS = {
  whatsapp: 'WhatsApp',
  webchat: 'Website Chat',
  facebook: 'Messenger',
  messenger: 'Messenger',
  instagram: 'Instagram',
};

const CONTROL_LABELS = {
  ai_active: 'AI active',
  human_active: 'Human active',
  awaiting_human: 'Awaiting human',
  ai_paused: 'AI paused',
};

const PAGE_SIZE = 25;
const MESSAGE_LIMIT = 50;

const LIST_INTERVAL = 12000;
const DETAIL_INTERVAL = 3000;
const HIDDEN_INTERVAL = 20000;

const HUMAN_MODE_REQUIRED =
  'Switch to Human mode to reply.';

const EMPTY_FILTERS = {
  status: '',
  controlMode: '',
  assigned: '',
  unread: false,
};

/* ==========================================
   HELPERS
========================================== */

function customerName(row) {
  return (
    row?.customer?.display_name ||
    row?.customer?.full_name ||
    row?.customer?.name ||
    row?.customer_name ||
    (
      row?.channel === 'webchat'
        ? 'Website visitor'
        : 'Customer'
    )
  );
}

function channelName(value) {
  return CHANNEL_LABELS[value] || value || '';
}

function controlName(value) {
  return CONTROL_LABELS[value] || 'Unknown';
}

function dateText(value) {
  if (!value) return '';

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString();
}

function getItems(data) {
  if (!Array.isArray(data?.items)) {
    throw new Error('Unexpected API response.');
  }

  return data.items;
}

function invalidateGeneration(ref) {
  ref.current += 1;
}

function isAccessError(error) {
  return [401, 403, 404].includes(
    Number(error?.status)
  );
}

function isControlError(error) {
  return (
    error?.errors?.[0]?.message ===
    'control_ai_active'
  );
}

function apiError(error) {
  const reason = error?.errors?.[0]?.message;

  const reasons = {
    control_ai_active:
      HUMAN_MODE_REQUIRED,

    ai_disabled:
      'AI is disabled for this channel.',

    ai_entitlement:
      'AI is not available under your current plan or usage allowance.',

    daily_token_limit:
      'Your daily AI token limit has been reached.',

    provider_unavailable:
      'The AI provider is temporarily unavailable.',

    endpoint_unavailable:
      'This channel endpoint is currently unavailable.',

    channel_unavailable:
      'This channel is currently unavailable.',

    conversation_closed:
      'This conversation is closed. Reopen it before replying.',

    not_entitled:
      'Messaging is not available on your current plan.',

    window_closed:
      'The WhatsApp 24-hour messaging window is closed. An approved template is required.',

    consent_required:
      'This customer has opted out of messages.',

    handover_not_waiting:
      'This request is no longer waiting. Refresh the conversation.',

    handover_already_accepted:
      'A team member already accepted this request.',

    unsupported_message_type: 'This message type is not supported by the current conversation.',

    template_not_found: 'The template is no longer available for this endpoint.',
    template_not_approved: 'This template is not approved.',
    invalid_template_variables: 'Check the template variable values and count.',
    invalid_text:
      'Enter a valid message.',
  };

  if (
    error?.code === 'CONVERSATION_409_VERSION'
  ) {
    return (
      'The conversation has changed. ' +
      'Please retry after refreshing its latest status.'
    );
  }

  if (
    error?.code === 'CONVERSATION_503_AI'
  ) {
    return (
      'AI is currently unavailable. ' +
      'Please try again later.'
    );
  }

  return (
    reasons[reason] ||
    error?.message ||
    reason ||
    'Unable to complete the request.'
  );
}

/*
 * Advisory messages never control AI/Human mode.
 * Only explicit backend conversation state does.
 */

function getAssistantWarning(messages) {
  const latestAssistant = [...messages]
    .reverse()
    .find(
      message =>
        message.role === 'assistant'
    );

  const code = latestAssistant?.error_code;

  if (!code) return '';

  const warnings = {
    daily_token_limit:
      'Daily AI token limit reached. Check your usage allowance.',

    provider_unavailable:
      'The AI provider is temporarily unavailable.',

    ai_entitlement:
      'AI usage is not available under the current plan.',

    ai_disabled:
      'AI is currently disabled for this channel.',

    token_limit:
      'The AI token limit has been reached.',

    credits_exhausted:
      'Available AI credits have been exhausted.',
  };

  return (
    warnings[code] ||
    'AI encountered an issue while processing a message.'
  );
}

function sanitizeListRow(row) {
  if (!row) return row;

  return {
    ...row,

    customer: row.customer
      ? {
          id: row.customer.id,

          display_name:
            row.customer.display_name,

          phone_masked:
            row.customer.phone_masked,
        }
      : null,
  };
}

function mergeListRow(previous, incoming) {
  if (!previous) return incoming;

  if (!incoming) return previous;

  const staleControl =
    Number(previous.control_version) >
    Number(incoming.control_version);

  return {
    ...previous,
    ...incoming,

    ...(staleControl
      ? {
          control_mode:
            previous.control_mode,

          control_version:
            previous.control_version,

          status:
            previous.status,
          capabilities: previous.capabilities,
        }
      : {}),
  };
}

const DELIVERY_RANK = {
  queued: 0,
  sending: 1,
  accepted: 2,
  sent: 3,
  failed: 4,
  unknown: 4,
  delivered: 5,
  read: 6,
};

function mergeMessages(previous, incoming) {
  const map = new Map(
    previous.map(message => [
      message.id,
      message,
    ])
  );

  incoming.forEach(message => {
    if (!message?.id) return;

    const old = map.get(message.id);

    const oldRank =
      DELIVERY_RANK[old?.delivery_state];

    const newRank =
      DELIVERY_RANK[message.delivery_state];

    const preserveDelivery =
      oldRank !== undefined &&
      (
        newRank === undefined ||
        oldRank > newRank
      );

    map.set(message.id, {
      ...old,
      ...message,

      attachment: mergeAttachment(old?.attachment, message.attachment),

      delivery_state: preserveDelivery
        ? old.delivery_state
        : message.delivery_state,
    });
  });

  return [...map.values()].sort(
    (a, b) =>
      Number(a.seq) - Number(b.seq)
  );
}

function savePdf(blob, conversationId) {
  const url = URL.createObjectURL(blob);

  const anchor =
    document.createElement('a');

  anchor.href = url;

  anchor.download =
    `conversation-${conversationId}.pdf`;

  document.body.appendChild(anchor);

  anchor.click();

  anchor.remove();

  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 30000);
}

/* ==========================================
   STAFF TYPING

   STRICT HUMAN MODE ONLY
========================================== */

/* ==========================================
   MESSAGE DELIVERY INDICATOR
========================================== */

function DeliveryStatus({ state }) {
  if (!state) return null;

  const states = {
    queued: {
      Icon: Clock,
      label: 'Queued',
    },

    sending: {
      Icon: Clock,
      label: 'Sending',
    },

    accepted: {
      Icon: Check,
      label: 'Accepted',
    },

    sent: {
      Icon: Check,
      label: 'Sent',
    },

    delivered: {
      Icon: CheckCheck,
      label: 'Delivered',
    },

    read: {
      Icon: CheckCheck,
      label: 'Read',
    },

    failed: {
      Icon: AlertCircle,
      label: 'Failed',
    },

    unknown: {
      Icon: AlertCircle,
      label: 'Delivery not confirmed',
    },
  };

  const item = states[state];

  if (!item) return null;

  const Icon = item.Icon;

  return (
    <span
      className={`si-delivery ${state}`}
      title={item.label}
      aria-label={item.label}
    >
      <Icon size={14} />
    </span>
  );
}

/* ==========================================
   ADVANCED FILTER DROPDOWN
========================================== */

function InboxFilters({
  filters,
  onChange,
  onReset,
}) {
  const [open, setOpen] =
    useState(false);

  const wrapperRef = useRef(null);

  const count = [
    filters.status,
    filters.controlMode,
    filters.assigned,
    filters.unread,
  ].filter(Boolean).length;

  useEffect(() => {
    if (!open) return undefined;

    function outsideClick(event) {
      if (
        !wrapperRef.current?.contains(
          event.target
        )
      ) {
        setOpen(false);
      }
    }

    function handleEscape(event) {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }

    document.addEventListener(
      'pointerdown',
      outsideClick
    );

    document.addEventListener(
      'keydown',
      handleEscape
    );

    return () => {
      document.removeEventListener(
        'pointerdown',
        outsideClick
      );

      document.removeEventListener(
        'keydown',
        handleEscape
      );
    };
  }, [open]);

  return (
    <div
      className="si-filter-wrapper"
      ref={wrapperRef}
    >
      <button
        type="button"
        className={`si-filter-trigger ${
          open || count
            ? 'active'
            : ''
        }`}
        aria-label="Conversation filters"
        aria-expanded={open}
        title="Filters"
        onClick={() =>
          setOpen(previous => !previous)
        }
      >
        <SlidersHorizontal size={17} />

        {count > 0 && (
          <span className="si-filter-count">
            {count}
          </span>
        )}
      </button>

      {open && (
        <div className="si-filter-dropdown">
          <div className="si-filter-heading">
            <strong>Filters</strong>

            <button
              type="button"
              aria-label="Close filters"
              onClick={() => setOpen(false)}
            >
              <X size={15} />
            </button>
          </div>

          <label>
            Conversation status

            <select
              value={filters.status}
              onChange={event =>
                onChange(
                  'status',
                  event.target.value
                )
              }
            >
              <option value="">
                All statuses
              </option>

              <option value="active">
                Active
              </option>

              <option value="closed">
                Closed
              </option>
            </select>
          </label>

          <label>
            Control mode

            <select
              value={filters.controlMode}
              onChange={event =>
                onChange(
                  'controlMode',
                  event.target.value
                )
              }
            >
              <option value="">
                All control modes
              </option>

              <option value="ai_active">
                AI active
              </option>

              <option value="human_active">
                Human active
              </option>

              <option value="awaiting_human">
                Awaiting human
              </option>

              <option value="ai_paused">
                AI paused
              </option>
            </select>
          </label>

          <label>
            Assignment

            <select
              value={filters.assigned}
              onChange={event =>
                onChange(
                  'assigned',
                  event.target.value
                )
              }
            >
              <option value="">
                All assignments
              </option>

              <option value="me">
                Assigned to me
              </option>

              <option value="none">
                Unassigned
              </option>
            </select>
          </label>

          <label className="si-unread-filter">
            <input
              type="checkbox"
              checked={filters.unread}
              onChange={event =>
                onChange(
                  'unread',
                  event.target.checked
                )
              }
            />

            Unread only
          </label>

          <div className="si-filter-footer">
            <button
              type="button"
              className="si-reset-filters"
              onClick={onReset}
            >
              Reset filters
            </button>

            <button
              type="button"
              className="si-filter-done"
              onClick={() => setOpen(false)}
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ==========================================
   SELECTED CONVERSATION PANEL
========================================== */

function ConversationPanel({
  api,
  canReplyPermission,
  conversationId,
  listRow,
  canManage,
  canClaim,
  userId,
  onBack,
  onUpdate,
  onRefreshList,
  onDeleted,
}) {
  const { Notice, showNotice } =
    useNotice();

  const [detail, setDetail] =
    useState(null);

  const [messages, setMessages] =
    useState([]);

  const [handoverEvents, setHandoverEvents] =
    useState([]);

  const [loading, setLoading] =
    useState(true);

  const [detailError, setDetailError] =
    useState('');

  const [olderAvailable, setOlderAvailable] =
    useState(false);

  const [loadingOlder, setLoadingOlder] =
    useState(false);

  const [draft, setDraft] =
    useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const fileInputRef = useRef(null);
  const uploadControllerRef = useRef(null);

  useEffect(() => () => uploadControllerRef.current?.abort(), []);

  const [sendError, setSendError] =
    useState('');

  const [busy, setBusy] =
    useState('');

  const [menuOpen, setMenuOpen] =
    useState(false);

  const [confirmation, setConfirmation] =
    useState(null);

  const [confirmError, setConfirmError] =
    useState('');

  const [accessBlocked, setAccessBlocked] =
    useState(false);

  const [controlRejected, setControlRejected] =
    useState(false);

  const menuRef = useRef(null);

  const menuButtonRef = useRef(null);

  const scrollRef = useRef(null);

  const detailRef = useRef(null);

  const messagesRef = useRef([]);

  const mountedRef = useRef(false);

  const operationLock = useRef(false);

  const mutationVersion = useRef(0);

  const lastReadRef = useRef(0);

  const readingRef = useRef(false);

  const olderLock = useRef(false);

  const stickToBottom = useRef(true);

  const restoreScroll = useRef(null);

  const requestKey = useRef(null);
  const templateRetryRef = useRef(null);

  const resendKeys = useRef(new Map());

  const refreshRef = useRef(() => {});

  const blockedRef = useRef(false);

  const controlRejectedRef = useRef(false);

  const noticeRef = useRef(showNotice);

  useEffect(() => {
    noticeRef.current = showNotice;
  }, [showNotice]);

  /* ========================================
     AUTHORITATIVE CONTROL STATE
  ======================================== */

  const selectedDetail =
    detail?.id === conversationId
      ? detail
      : null;

  const current =
    selectedDetail || listRow;

  const mode =
    selectedDetail?.control_mode;

  const isAI =
    mode === 'ai_active';

  const isHuman =
    mode === 'human_active';

  const isClosed =
    selectedDetail?.status === 'closed';

  /*
   * IMPORTANT:
   *
   * Composer is permitted ONLY when the
   * backend confirms human_active.
   *
   * ai_active      => disabled
   * ai_paused      => disabled
   * awaiting_human => disabled
   */

  const gates = composerCapabilities(selectedDetail, canReplyPermission && !accessBlocked && !controlRejected);
  const canReply = gates.text || gates.attachments;
  const canEditDraft = selectedFile ? canSendMessageType(gates, fileKind(selectedFile)) : gates.text;
  const composeNotice = canReplyPermission ? composerNotice(gates) : 'You do not have permission to reply.';
  const canTakeover = gates.takeover;
  const canAccept = gates.accept;

  const fullPhone =
    selectedDetail?.customer?.phone_e164;

  const customerEmail =
    selectedDetail?.customer?.email;

  const markerGroups = useMemo(
    () => groupHandoverEvents(
      handoverEvents,
      messages
    ),
    [handoverEvents, messages]
  );

  const assistantWarning = useMemo(
    () => getAssistantWarning(messages),
    [messages]
  );

  const handleControlRejected = useCallback(
    () => {
      if (!mountedRef.current) return;

      if (!controlRejectedRef.current) {
        noticeRef.current(
          HUMAN_MODE_REQUIRED,
          'warning'
        );
      }

      controlRejectedRef.current = true;

      setControlRejected(true);

      setSendError(
        HUMAN_MODE_REQUIRED
      );

      refreshRef.current();
    },
    []
  );

  const sendTyping = useCallback(active => {
    const latest = detailRef.current;
    if (!mountedRef.current || latest?.id !== conversationId || !composerCapabilities(latest, canReplyPermission && !blockedRef.current && !controlRejectedRef.current).typing) return Promise.resolve();
    return api.typing(conversationId, active);
  }, [api, conversationId, canReplyPermission]);
  const {
    change: changeTyping,
    stop: stopTyping,
  } = useStaffTyping({
    enabled: gates.typing && (canEditDraft || gates.templates) && !busy,
    send: sendTyping,
    onRejected: error => {
      if (isControlError(error)) handleControlRejected();
      else if (Number(error?.status) === 409) refreshRef.current();
    },
  });

  /* ========================================
     FULL DETAIL RESPONSE
  ======================================== */

  const applyFullDetail = useCallback(
    incoming => {
      if (
        incoming?.id !== conversationId
      ) {
        throw new Error(
          'Unexpected conversation detail.'
        );
      }

      const previous =
        detailRef.current;

      /*
       * Reject stale control metadata.
       * Customer details still come from
       * the authenticated GET response.
       */

      const staleControl =
        previous?.id === conversationId &&
        Number(previous.control_version) >
          Number(incoming.control_version);

      const next = {
        ...incoming,

        ...(staleControl
          ? {
              control_mode:
                previous.control_mode,

              control_version:
                previous.control_version,

              status:
                previous.status,
              capabilities: previous.capabilities,
            }
          : {}),
      };

      detailRef.current = next;

      setDetail(next);

      lastReadRef.current = Math.max(
        lastReadRef.current,

        Number(next.last_read_seq) || 0
      );

      if (!staleControl) {
        controlRejectedRef.current =
          false;

        setControlRejected(false);
      }

      onUpdate(next);
    },
    [conversationId, onUpdate]
  );

  /* ========================================
     ACTION RESPONSE

     Preserve full contact information.
  ======================================== */

  const applyActionDetail = useCallback(
    incoming => {
      if (
        incoming?.id !== conversationId
      ) {
        return;
      }

      const {
        customer,
        ...metadata
      } = incoming;

      const previous =
        detailRef.current;

      if (
        previous?.id === conversationId &&
        Number(metadata.control_version) >=
          Number(previous.control_version)
      ) {
        const next = {
          ...mergeComposerAction(previous, metadata),

          customer:
            customer === null
              ? null
              : customer?.id &&
                customer.id !==
                  previous.customer?.id
                ? null
                : previous.customer,
        };

        detailRef.current = next;

        setDetail(next);

        controlRejectedRef.current =
          false;

        setControlRejected(false);
      }

      onUpdate(incoming);
    },
    [conversationId, onUpdate]
  );

  const clearRestrictedData = useCallback(
    () => {
      blockedRef.current = true;

      detailRef.current = null;

      messagesRef.current = [];

      setDetail(null);

      setMessages([]);
      setHandoverEvents([]);

      setDraft('');
      setSelectedFile(null);
      requestKey.current = null;
      templateRetryRef.current = null;
      uploadControllerRef.current?.abort();

      setMenuOpen(false);

      setConfirmation(null);

      setAccessBlocked(true);
    },
    []
  );

  // Signed storage links are retrieved through the authenticated conversation API.
  const downloadMedia = useCallback(
    (attachmentId, signal) => api.download(conversationId, attachmentId, signal),
    [api, conversationId]
  );

  const refreshMediaMessage = useCallback(async (messageId, seq, signal) => {
    if (!mountedRef.current || blockedRef.current || operationLock.current) return;
    const version = mutationVersion.current;
    try {
      const page = await api.messages(conversationId, {
        ...mediaRefreshQuery(Number(seq)), signal,
      });
      if (signal?.aborted || !mountedRef.current || blockedRef.current || version !== mutationVersion.current) return;
      const incoming = getItems(page).find(item => item.id === messageId);
      if (!incoming) return;
      const merged = mergeMessages(messagesRef.current, [incoming]);
      messagesRef.current = merged;
      setMessages(merged);
    } catch (error) {
      if (!signal?.aborted && mountedRef.current && isAccessError(error)) {
        clearRestrictedData();
        setDetailError(apiError(error));
      }
    }
  }, [api, conversationId, clearRestrictedData]);

  /* ========================================
     POLL DETAIL AND MESSAGES
  ======================================== */

  useEffect(() => {
    let alive = true;
    let running = false;
    let rerun = false;
    let initial = true;
    let timer;

    const controller =
      new AbortController();

    mountedRef.current = true;

    async function poll() {
      if (!alive) return;

      clearTimeout(timer);

      if (running) {
        rerun = true;
        return;
      }

      if (operationLock.current) {
        timer = setTimeout(
          poll,
          500
        );

        return;
      }

      if (blockedRef.current) {
        return;
      }

      running = true;

      const version =
        mutationVersion.current;

      let interval =
        document.visibilityState ===
        'visible'
          ? DETAIL_INTERVAL
          : HIDDEN_INTERVAL;

      const valid = () =>
        alive &&
        !blockedRef.current &&
        version === mutationVersion.current;

      try {
        const header = await api.get(
          conversationId,
          controller.signal
        );

        if (!valid()) return;

        applyFullDetail(
          header?.conversation || header
        );

        const latestSeq = Math.max(
          0,

          ...messagesRef.current.map(
            message =>
              Number(message.seq) || 0
          )
        );

        const pending =
          messagesRef.current.some(
            message =>
              message.direction ===
                'outbound' &&
              [
                'queued',
                'sending',
                'accepted',
                'sent',
                'delivered',
              ].includes(
                message.delivery_state
              )
          );

        const data = await api.messages(
          conversationId,
          {
            after_seq:
              latestSeq || undefined,

            limit:
              MESSAGE_LIMIT,

            signal:
              controller.signal,
          }
        );

        if (!valid()) return;

        setHandoverEvents(
          Array.isArray(data.handover_events)
            ? data.handover_events
            : []
        );

        let incoming = getItems(data);

        if (initial) {
          setOlderAvailable(
            data.has_more === true
          );

          initial = false;
        } else if (
          latestSeq &&
          pending
        ) {
          try {
            const latest =
              await api.messages(
                conversationId,
                {
                  limit: MESSAGE_LIMIT,

                  signal:
                    controller.signal,
                }
              );

            if (!valid()) return;

            incoming = mergeMessages(
              incoming,
              getItems(latest)
            );
          } catch (error) {
            if (isAccessError(error)) {
              throw error;
            }
          }
        }

        if (!valid()) return;

        const merged = mergeMessages(
          messagesRef.current,
          incoming
        );

        messagesRef.current = merged;

        setMessages(merged);

        setDetailError('');

        if (
          latestSeq &&
          data.has_more === true
        ) {
          interval = 0;
        }
      } catch (error) {
        if (!valid()) return;

        if (isAccessError(error)) {
          clearRestrictedData();
        }

        setDetailError(
          apiError(error)
        );

        interval = 10000;
      } finally {
        running = false;

        if (alive) {
          setLoading(false);

          if (!blockedRef.current) {
            timer = setTimeout(
              poll,

              rerun
                ? 0
                : interval
            );

            rerun = false;
          }
        }
      }
    }

    function wake() {
      clearTimeout(timer);

      if (running) {
        rerun = true;
      } else {
        poll();
      }
    }

    function handleVisibility() {
      if (
        document.visibilityState ===
        'visible'
      ) {
        wake();
      }
    }

    refreshRef.current = wake;

    poll();

    window.addEventListener(
      'focus',
      wake
    );

    window.addEventListener(
      'online',
      wake
    );

    document.addEventListener(
      'visibilitychange',
      handleVisibility
    );

    return () => {
      alive = false;

      mountedRef.current = false;

      controller.abort();

      clearTimeout(timer);

      window.removeEventListener(
        'focus',
        wake
      );

      window.removeEventListener(
        'online',
        wake
      );

      document.removeEventListener(
        'visibilitychange',
        handleVisibility
      );
    };
  }, [
    api,
    conversationId,
    applyFullDetail,
    clearRestrictedData,
  ]);

  /* ========================================
     THREE DOT MENU
  ======================================== */

  useEffect(() => {
    if (!menuOpen) return undefined;

    function outsideClick(event) {
      if (
        !menuRef.current?.contains(
          event.target
        )
      ) {
        setMenuOpen(false);
      }
    }

    function onKeyDown(event) {
      if (event.key === 'Escape') {
        setMenuOpen(false);

        menuButtonRef.current?.focus();
      }
    }

    document.addEventListener(
      'pointerdown',
      outsideClick
    );

    document.addEventListener(
      'keydown',
      onKeyDown
    );

    return () => {
      document.removeEventListener(
        'pointerdown',
        outsideClick
      );

      document.removeEventListener(
        'keydown',
        onKeyDown
      );
    };
  }, [menuOpen]);

  /* ========================================
     READ STATUS
  ======================================== */

  const markVisibleRead = useCallback(
    async () => {
      if (
        !messages.length ||
        blockedRef.current ||
        operationLock.current ||
        readingRef.current ||
        !stickToBottom.current ||
        document.visibilityState !==
          'visible'
      ) {
        return;
      }

      const element =
        scrollRef.current;

      if (
        !element ||
        element.scrollHeight -
          element.scrollTop -
          element.clientHeight > 60
      ) {
        return;
      }

      const maxSeq = Math.max(
        ...messages.map(
          message =>
            Number(message.seq) || 0
        )
      );

      if (
        maxSeq <= lastReadRef.current
      ) {
        return;
      }

      readingRef.current = true;

      const version =
        mutationVersion.current;

      try {
        const result = await api.markRead(
          conversationId,
          maxSeq
        );

        if (
          !mountedRef.current ||
          blockedRef.current ||
          version !== mutationVersion.current
        ) {
          return;
        }

        const updated =
          result?.conversation;

        if (
          updated?.id === conversationId
        ) {
          lastReadRef.current = Math.max(
            lastReadRef.current,

            Number(updated.last_read_seq) || 0
          );

          onUpdate(updated);

          if (
            detailRef.current?.id ===
            conversationId
          ) {
            const previous = detailRef.current;
            const next = Number(updated.control_version) >= Number(previous.control_version)
              ? mergeComposerAction(previous, { ...updated, customer: previous.customer })
              : { ...previous, unread_count: updated.unread_count, last_read_seq: updated.last_read_seq };

            detailRef.current = next;

            setDetail(next);
          }
        }
      } catch (error) {
        if (
          mountedRef.current &&
          isAccessError(error)
        ) {
          clearRestrictedData();

          setDetailError(
            apiError(error)
          );
        }
      } finally {
        readingRef.current = false;
      }
    },
    [
      api,
      conversationId,
      messages,
      onUpdate,
      clearRestrictedData,
    ]
  );

  useLayoutEffect(() => {
    const element =
      scrollRef.current;

    if (!element) return;

    if (restoreScroll.current) {
      const previous =
        restoreScroll.current;

      element.scrollTop =
        element.scrollHeight -
        previous.height +
        previous.top;

      restoreScroll.current = null;
    } else if (
      stickToBottom.current
    ) {
      element.scrollTop =
        element.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    markVisibleRead();
  }, [markVisibleRead]);

  useEffect(() => {
    function onVisible() {
      markVisibleRead();
    }

    window.addEventListener(
      'focus',
      onVisible
    );

    document.addEventListener(
      'visibilitychange',
      onVisible
    );

    return () => {
      window.removeEventListener(
        'focus',
        onVisible
      );

      document.removeEventListener(
        'visibilitychange',
        onVisible
      );
    };
  }, [markVisibleRead]);

  /* ========================================
     LOAD OLDER MESSAGES
  ======================================== */

  async function loadOlder() {
    if (
      olderLock.current ||
      !messages.length ||
      !olderAvailable ||
      accessBlocked
    ) {
      return;
    }

    olderLock.current = true;

    setLoadingOlder(true);

    const version =
      mutationVersion.current;

    try {
      const smallestSeq = Math.min(
        ...messages.map(
          message =>
            Number(message.seq)
        )
      );

      const data = await api.messages(
        conversationId,
        {
          before_seq: smallestSeq,
          limit: MESSAGE_LIMIT,
        }
      );

      if (
        !mountedRef.current ||
        blockedRef.current ||
        version !== mutationVersion.current
      ) {
        return;
      }

      const element =
        scrollRef.current;

      if (element) {
        restoreScroll.current = {
          height:
            element.scrollHeight,

          top:
            element.scrollTop,
        };

        stickToBottom.current = false;
      }

      const merged = mergeMessages(
        messagesRef.current,
        getItems(data)
      );

      messagesRef.current = merged;

      setMessages(merged);

      setOlderAvailable(
        data.has_more === true
      );
    } catch (error) {
      if (!mountedRef.current) return;

      if (isAccessError(error)) {
        clearRestrictedData();
      }

      showNotice(
        apiError(error),
        'error'
      );
    } finally {
      olderLock.current = false;

      if (mountedRef.current) {
        setLoadingOlder(false);
      }
    }
  }

  /* ========================================
     CHECK LATEST HUMAN CONTROL
  ======================================== */

  function hasHumanControl() {
    const latest =
      detailRef.current;

    return (
      latest?.id === conversationId &&
      canReplyPermission &&
      latest.status === 'active' &&
      latest.control_mode === 'human_active' &&
      !blockedRef.current &&
      !controlRejectedRef.current
    );
  }

  function latestCanSend(type) {
    return hasHumanControl() && canSendMessageType(composerCapabilities(detailRef.current, canReplyPermission), type);
  }

  /* ========================================
     SERIALIZED ACTIONS
  ======================================== */

  async function runOperation(
    name,
    operation,
    {
      refresh = true,
      modal = false,
    } = {}
  ) {
    if (
      operationLock.current ||
      blockedRef.current
    ) {
      return false;
    }

    operationLock.current = true;

    invalidateGeneration(
      mutationVersion
    );

    setBusy(name);

    setConfirmError('');

    stopTyping();

    try {
      await operation();

      if (mountedRef.current) {
        setConfirmation(null);
      }

      return true;
    } catch (error) {
      if (!mountedRef.current) {
        return false;
      }

      const message =
        apiError(error);

      if (isControlError(error)) {
        handleControlRejected();
      } else if (error?.code === 'CONVERSATION_409_NOT_SENDABLE' && detailRef.current) {
        const next = { ...detailRef.current, capabilities: null };
        detailRef.current = next;
        setDetail(next);
      }

      if (
        [401, 404].includes(
          Number(error?.status)
        )
      ) {
        clearRestrictedData();

        setDetailError(message);
      }

      if (modal) {
        setConfirmError(message);
      }

      if (name === 'send') {
        setSendError(message);
      }

      if (
        error?.code ===
        'CONVERSATION_409_VERSION' ||

        (
          name === 'accept' &&
          Number(error?.status) === 409
        )
      ) {
        setConfirmation(null);
        onRefreshList();
      }

      if (!isControlError(error)) {
        showNotice(
          message,
          'error'
        );
      }

      return false;
    } finally {
      operationLock.current = false;

      if (mountedRef.current) {
        setBusy('');

        if (
          refresh &&
          !blockedRef.current
        ) {
          refreshRef.current();
        }
      }
    }
  }

  /* ========================================
     SEND MESSAGE

     NO AUTOMATIC HUMAN TAKEOVER
  ======================================== */

  async function send(event) {
    event.preventDefault();
    if (!hasHumanControl()) {
      setSendError(HUMAN_MODE_REQUIRED);
      showNotice(HUMAN_MODE_REQUIRED, 'warning');
      return;
    }

    const text = draft.trim();
    const file = selectedFile;
    if ((!text && !file) || text.length > 4096 || operationLock.current) return;
    const type = file ? fileKind(file) : 'text';
    if (!latestCanSend(type)) { setSendError('This message type is currently unavailable. Refresh or remove the attachment.'); return; }

    setSendError('');
    // A retry of the same file and caption reuses the same upload and idempotency key.
    if (!requestKey.current || requestKey.current.text !== text || requestKey.current.file !== file) {
      requestKey.current = { text, file, id: crypto.randomUUID(), attachment: null };
    }

    await runOperation('send', async () => {
      const attempt = requestKey.current;
      if (!latestCanSend(type)) throw new Error('This message type is currently unavailable.');

      if (file && !attempt.attachment) {
        if (!file.size) throw new Error('Choose a non-empty file.');
        const controller = new AbortController();
        uploadControllerRef.current = controller;
        try {
          const uploaded = await api.upload(conversationId, file, fileKind(file), controller.signal);
          attempt.attachment = validateStoredAttachment(uploaded);
        } finally {
          if (uploadControllerRef.current === controller) uploadControllerRef.current = null;
        }
      }

      // A route change, denied permission or control change must not send after upload.
      if (!mountedRef.current || blockedRef.current) return;
      if (!latestCanSend(attempt.attachment?.kind || type)) throw new Error('This message type is currently unavailable.');

      const payload = attempt.attachment
        ? {
            client_message_id: attempt.id,
            message_type: attempt.attachment.kind,
            attachment_id: attempt.attachment.id,
            ...(text ? { caption: text } : {}),
          }
        : { client_message_id: attempt.id, message_type: 'text', text };

      let result;
      try {
        result = await api.sendMessage(conversationId, payload);
      } catch (error) {
        if (error?.code === 'CONVERSATION_409_IDEMPOTENCY') {
          // Keep the uploaded file, but replace a conflicting send key.
          requestKey.current = { ...attempt, id: crypto.randomUUID() };
        }
        throw error;
      }

      if (!mountedRef.current || blockedRef.current) return;
      if (!result?.message?.id) throw new Error('Message confirmation was not returned. Retry using the same draft.');

      const merged = mergeMessages(messagesRef.current, [result.message]);
      messagesRef.current = merged;
      stickToBottom.current = true;
      setMessages(merged);
      requestKey.current = null;
      setDraft('');
      setSelectedFile(null);
      showNotice('Message accepted.', 'success');
      onRefreshList();
    });
  }

  const loadTemplates = useCallback((endpointId, refresh, signal) => api.templates(endpointId, refresh, signal), [api]);
  async function sendTemplate(payload, resetKey, endpointId) {
    if (!latestCanSend('template') || detailRef.current?.endpoint_id !== endpointId) return false;
    return runOperation('send', async () => {
      if (!latestCanSend('template') || detailRef.current?.endpoint_id !== endpointId) throw new Error('Template sending is currently unavailable.');
      let result;
      try { result = await api.sendMessage(conversationId, payload); }
      catch (error) { if (error?.code === 'CONVERSATION_409_IDEMPOTENCY') resetKey(); throw error; }
      if (!mountedRef.current || blockedRef.current) return;
      if (!result?.message?.id) throw new Error('Message confirmation was not returned. Retry the same template.');
      const merged = mergeMessages(messagesRef.current, [result.message]);
      messagesRef.current = merged;
      stickToBottom.current = true;
      setMessages(merged);
      showNotice('Template accepted.', 'success');
      onRefreshList();
    });
  }

  /* ========================================
     EXPLICIT AI / HUMAN CONTROL
  ======================================== */

  async function switchControl(target) {
    const latest =
      detailRef.current;

    if (
      !latest ||
      !canReplyPermission || blockedRef.current ||
      latest.id !== conversationId ||
      latest.status !== 'active' ||
      !Number.isInteger(
        latest.control_version
      )
    ) {
      return;
    }

    if (target === 'ai' && !['human_active', 'awaiting_human'].includes(latest.control_mode)) return;

    if (
      target === 'accept' &&
      latest.control_mode !== 'awaiting_human'
    ) {
      setConfirmation(null);

      showNotice(
        'This request is no longer waiting.',
        'warning'
      );

      refreshRef.current();
      onRefreshList();

      return;
    }

    const expectedMode =
      target === 'ai'
        ? 'ai_active'
        : 'human_active';

    if (
      latest.control_mode === expectedMode
    ) {
      setConfirmation(null);
      return;
    }

    await runOperation(
      target,
      async () => {
        const result =
          target === 'ai'
            ? await api.returnToAI(
                conversationId,

                latest.control_version
              )
            : target === 'accept'
              ? await api.accept(
                  conversationId,
                  latest.control_version
                )
              : await api.takeover(
                  conversationId,
                  latest.control_version
                );

        if (!mountedRef.current) return;

        const updated =
          result?.conversation;

        if (
          updated?.id !== conversationId ||
          updated.control_mode !==
            expectedMode
        ) {
          throw new Error(
            'The server did not confirm the requested control mode.'
          );
        }

        /*
         * Update mode ONLY from the
         * successful backend response.
         */

        applyActionDetail(updated);

        setSendError('');

        setControlRejected(false);

        controlRejectedRef.current =
          false;

        showNotice(
          target === 'ai'
            ? 'AI is now handling this conversation.'
            : target === 'accept'
              ? 'Handover accepted. You can now reply.'
              : 'Human mode enabled. You can now reply.',

          'success'
        );

        const inFlight =
          Number(
            result.in_flight_messages
          ) || 0;

        if (inFlight > 0) {
          showNotice(
            `${inFlight} message(s) were already in flight and could not be stopped.`,

            'warning'
          );
        }

        onRefreshList();
      },
      {
        modal: true,
      }
    );
  }

  /* ========================================
     DOWNLOAD CHAT
  ======================================== */

  async function assignConversation(targetId) {
    const latest =
      detailRef.current;

    if (
      !latest ||
      latest.id !== conversationId ||
      latest.status !== 'active'
    ) {
      return;
    }

    if (
      !canManage &&
      !(
        canClaim &&
        !latest.assigned_user_id &&
        targetId === userId
      )
    ) {
      setConfirmError(
        'You cannot make this assignment.'
      );

      return;
    }

    await runOperation(
      'assign',

      async () => {
        const result =
          await api.assign(
            conversationId,
            targetId || null
          );

        if (!mountedRef.current) return;

        const updated =
          result?.conversation;

        if (
          updated?.id !== conversationId ||
          (updated.assigned_user_id || null) !==
            (targetId || null)
        ) {
          throw new Error(
            'Assignment was not confirmed. Refresh the conversation.'
          );
        }

        applyActionDetail(updated);

        showNotice(
          'Assignment updated.',
          'success'
        );

        onRefreshList();
      },

      { modal: true }
    );
  }

  async function downloadChat() {
    setMenuOpen(false);

    await runOperation(
      'download',
      async () => {
        const blob =
          await api.downloadConversation(
            conversationId
          );

        if (!mountedRef.current) return;

        savePdf(
          blob,
          conversationId
        );

        showNotice(
          'Chat PDF download started.',
          'success'
        );
      },
      {
        refresh: true,
      }
    );
  }

  /* ========================================
     PERMANENT CHAT DELETION
  ======================================== */

  async function deleteChat() {
    if (!canManage) return;

    await runOperation(
      'delete',
      async () => {
        await api.deleteConversation(
          conversationId
        );

        if (!mountedRef.current) return;

        blockedRef.current = true;

        detailRef.current = null;

        messagesRef.current = [];

        setDetail(null);

        setMessages([]);

        setDraft('');

        setConfirmation(null);

        setMenuOpen(false);

        showNotice(
          'Conversation deleted successfully.',
          'success'
        );

        onDeleted(conversationId);
      },
      {
        refresh: false,
        modal: true,
      }
    );
  }

  /* ========================================
     CLOSE / REOPEN
  ======================================== */

  async function changeConversationStatus(
    action
  ) {
    await runOperation(
      action,
      async () => {
        const result =
          action === 'close'
            ? await api.close(
                conversationId
              )
            : await api.reopen(
                conversationId
              );

        if (!mountedRef.current) return;

        const updated =
          result?.conversation;

        if (
          updated?.id !== conversationId
        ) {
          throw new Error(
            'The server did not return the updated conversation.'
          );
        }

        applyActionDetail(updated);

        showNotice(
          action === 'close'
            ? 'Conversation closed.'
            : 'Conversation reopened.',

          'success'
        );

        if (
          Number(
            result?.in_flight_messages
          ) > 0
        ) {
          showNotice(
            'Some messages were already in flight.',

            'warning'
          );
        }

        onRefreshList();
      },
      {
        modal: true,
      }
    );
  }

  /* ========================================
     RESEND MESSAGE

     HUMAN MODE ONLY
  ======================================== */

  async function resendMessage(message) {
    if (
      !latestCanSend(message?.message_type) ||
      !message?.id
    ) {
      setConfirmError(
        HUMAN_MODE_REQUIRED
      );

      showNotice(
        HUMAN_MODE_REQUIRED,
        'warning'
      );

      return;
    }

    await runOperation(
      'resend',
      async () => {
        if (!latestCanSend(message.message_type)) throw new Error('This message type is currently unavailable.');
        if (
          !resendKeys.current.has(
            message.id
          )
        ) {
          resendKeys.current.set(
            message.id,

            crypto.randomUUID()
          );
        }

        let result;

        try {
          result = await api.resend(
            conversationId,

            message.id,

            resendKeys.current.get(
              message.id
            )
          );
        } catch (error) {
          if (
            error?.code ===
            'CONVERSATION_409_IDEMPOTENCY'
          ) {
            resendKeys.current.delete(
              message.id
            );
          }

          throw error;
        }

        if (!mountedRef.current) return;

        if (result?.message?.id) {
          const merged =
            mergeMessages(
              messagesRef.current,

              [result.message]
            );

          messagesRef.current = merged;

          setMessages(merged);
        }

        resendKeys.current.delete(
          message.id
        );

        showNotice(
          'Message resend accepted.',
          'success'
        );
      },
      {
        modal: true,
      }
    );
  }

  /* ========================================
     CONFIRMATION MODALS
  ======================================== */

  function openConfirmation(
    action,
    message = null
  ) {
    if (operationLock.current || (!canReplyPermission && ['ai', 'human', 'accept', 'resend'].includes(action))) return;

    setMenuOpen(false);

    setConfirmError('');

    setConfirmation({
      action,
      message,
    });
  }

  function closeConfirmation() {
    if (!operationLock.current) {
      setConfirmation(null);

      setConfirmError('');
    }
  }

  function confirmAction() {
    if (!confirmation) return;

    switch (confirmation.action) {
      case 'delete':
        deleteChat();
        break;

      case 'ai':
        switchControl('ai');
        break;

      case 'human':
        switchControl('human');
        break;

      case 'accept':
        switchControl('accept');
        break;

      case 'assign':
        assignConversation(
          confirmation.message
        );
        break;

      case 'close':
        changeConversationStatus('close');
        break;

      case 'reopen':
        changeConversationStatus('reopen');
        break;

      case 'resend':
        resendMessage(
          confirmation.message
        );
        break;

      default:
        break;
    }
  }

  const confirmationContent = {
    delete: {
      title:
        'Delete conversation?',

      description:
        'This conversation and all its messages will be permanently deleted.',

      warning:
        'This action cannot be undone.',

      button:
        'Confirm Delete',

      danger: true,
    },

    ai: {
      title:
        'Return conversation to AI?',

      description:
        'AI will resume this conversation. A customer-approved handover can later enter the waiting queue. Manual replies are disabled until Human mode resumes.',

      button:
        'Confirm',
    },

    accept: {
      title: 'Accept human handover?',

      description:
        'Accept this waiting request and begin replying as a team member.',

      button: 'Accept',
    },

    assign: {
      title: 'Update assignment?',

      description:
        confirmation?.message
          ? 'Assign this conversation to the selected team member?'
          : 'Remove the current assignment?',

      button: 'Confirm',
    },

    human: {
      title:
        'Switch to Human mode?',

      description:
        'AI replies will stop. You will be able to manually reply to this customer.',

      button:
        'Confirm',
    },

    close: {
      title:
        'Close conversation?',

      description:
        'Conversation history will be preserved. Queued unsent messages may be cancelled.',

      button:
        'Confirm',
    },

    reopen: {
      title:
        'Reopen conversation?',

      description:
        'This conversation will become active again.',

      button:
        'Confirm',
    },

    resend: {
      title:
        'Resend message?',

      description:
        confirmation?.message?.delivery_state ===
        'unknown'
          ? 'This message may already have been delivered. Resending could create a duplicate.'
          : 'Send this failed message again?',

      button:
        'Confirm Resend',
    },
  };

  const modalContent =
    confirmation
      ? confirmationContent[
          confirmation.action
        ]
      : null;

  const alreadyResent = useMemo(
    () =>
      new Set(
        messages
          .map(
            message =>
              message.resend_of_message_id
          )
          .filter(Boolean)
      ),
    [messages]
  );

  /* ========================================
     COMPOSER PLACEHOLDER
  ======================================== */

  const composerPlaceholder =
    !selectedDetail
      ? 'Loading conversation…'
        : isClosed
        ? 'Conversation closed'
        : !canReply
          ? 'Reply unavailable'
          : 'Write a reply…';

  /* ========================================
     CHAT HEADER
  ======================================== */

  return (
    <div className="dp-chat-active-view">
      {Notice}

      <header className="dp-chat-active-header si-header">

        <button
          type="button"
          className="dp-chat-back-button"
          aria-label="Back to conversations"
          onClick={onBack}
        >
          <ArrowLeft size={18} />
        </button>

        <span className="dp-chat-avatar">
          {accessBlocked
            ? '?'
            : customerName(current)
                .charAt(0)
                .toUpperCase()}
        </span>

        <div className="dp-chat-header-user si-customer">

          <strong>
            {accessBlocked
              ? 'Conversation unavailable'
              : customerName(current)}
          </strong>

          {!accessBlocked && (
            <small className="si-header-status">

              {channelName(
                current?.channel
              )}

              {' · '}

              {current?.status || 'Loading'}

              {selectedDetail && (
                <>
                  {' · '}

                  <span
                    className={`si-mode-label ${
                      mode || ''
                    }`}
                  >
                    {controlName(mode)}
                  </span>
                </>
              )}
            </small>
          )}

          {!accessBlocked &&
            customerEmail && (
              <a
                className="si-contact-line"
                href={`mailto:${customerEmail}`}
              >
                <Mail size={13} />

                <span>
                  {customerEmail}
                </span>
              </a>
            )}

          {!accessBlocked &&
            fullPhone && (
              <a
                className="si-contact-line si-customer-phone"
                href={`tel:${fullPhone}`}
              >
                <Phone size={13} />

                <span>
                  {fullPhone}
                </span>
              </a>
            )}
        </div>

        {selectedDetail &&
          !accessBlocked && (
            <div className="si-header-actions">

              {/* Explicit AI / Human switch */}

              {canReplyPermission && <div
                className="si-control-switch"
                aria-label="Conversation control"
              >
                <button
                  type="button"
                  className={`si-control-button ${
                    isAI ? 'active' : ''
                  }`}
                  aria-pressed={isAI}
                  disabled={
                    Boolean(busy) ||
                    isClosed ||
                    !['human_active', 'awaiting_human'].includes(mode) ||
                    !Number.isInteger(
                      selectedDetail.control_version
                    )
                  }
                  onClick={() =>
                    openConfirmation('ai')
                  }
                >
                  {busy === 'ai' ? (
                    <Loader2
                      size={15}
                      className="si-spin"
                    />
                  ) : (
                    <Bot size={15} />
                  )}

                  <span>AI</span>
                </button>

                <button
                  type="button"
                  className={`si-control-button ${
                    isHuman ? 'active' : ''
                  }`}
                  aria-pressed={isHuman}
                  disabled={
                    Boolean(busy) ||
                    isClosed ||
                    !canTakeover ||
                    !Number.isInteger(
                      selectedDetail.control_version
                    )
                  }
                  onClick={() =>
                    openConfirmation('human')
                  }
                >
                  {busy === 'human' ? (
                    <Loader2
                      size={15}
                      className="si-spin"
                    />
                  ) : (
                    <UserRound size={15} />
                  )}

                  <span>{isHuman ? 'Human' : 'Take over'}</span>
                </button>
                {canAccept && <button type="button" className="si-control-button" disabled={Boolean(busy)} onClick={() => openConfirmation('accept')}>Accept</button>}
              </div>}

              {/* Three dots — right header only */}

              <div
                className="si-menu-wrapper"
                ref={menuRef}
              >
                <button
                  type="button"
                  ref={menuButtonRef}
                  className={`si-menu-trigger ${
                    menuOpen ? 'active' : ''
                  }`}
                  aria-label="Conversation options"
                  aria-expanded={menuOpen}
                  disabled={Boolean(busy)}
                  onClick={() =>
                    setMenuOpen(
                      previous => !previous
                    )
                  }
                >
                  {busy === 'download' ? (
                    <Loader2
                      size={18}
                      className="si-spin"
                    />
                  ) : (
                    <MoreVertical size={20} />
                  )}
                </button>

                {menuOpen && (
                  <div
                    className="si-dropdown"
                    aria-label="Conversation actions"
                  >
                    <button
                      type="button"
                      onClick={downloadChat}
                    >
                      <Download size={16} />

                      <span>
                        Download Chat
                      </span>

                      <small>PDF</small>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        openConfirmation(
                          isClosed
                            ? 'reopen'
                            : 'close'
                        )
                      }
                    >
                      {isClosed ? (
                        <RotateCcw size={16} />
                      ) : (
                        <Archive size={16} />
                      )}

                      <span>
                        {isClosed
                          ? 'Reopen Chat'
                          : 'Close Chat'}
                      </span>
                    </button>

                    {canManage && (
                      <>
                        <div className="si-dropdown-divider" />

                        <button
                          type="button"
                          className="si-delete-option"
                          onClick={() =>
                            openConfirmation(
                              'delete'
                            )
                          }
                        >
                          <Trash2 size={16} />

                          <span>
                            Delete Chat
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
      </header>

      {selectedDetail && !accessBlocked && (
        <>
          <HandoverContext
            detail={selectedDetail}
          />

          {!isClosed &&
            (
              canManage ||
              (
                canClaim &&
                !selectedDetail.assigned_user_id
              )
            ) && (

              <AssignmentPicker

                currentId={
                  selectedDetail.assigned_user_id || ''
                }

                userId={userId}

                canManage={canManage}

                disabled={Boolean(busy)}

                onSelect={value =>
                  openConfirmation(
                    'assign',
                    value
                  )
                }
              />

            )}

        </>
      )}

      {/* AI advisory does not change control mode */}

      {!accessBlocked &&
        assistantWarning &&
        isAI && (
          <div
            className="si-advisory-banner"
            role="status"
          >
            <AlertCircle size={16} />

            <div>
              <strong>
                AI service notice
              </strong>

              <span>
                {assistantWarning}
              </span>
            </div>
          </div>
        )}

      {/* MESSAGE HISTORY */}

      <section
        className="dp-chat-message-list"
        ref={scrollRef}
        onScroll={event => {
          const element =
            event.currentTarget;

          stickToBottom.current =
            element.scrollHeight -
              element.scrollTop -
              element.clientHeight < 60;

          if (
            stickToBottom.current
          ) {
            markVisibleRead();
          }
        }}
      >
        {olderAvailable &&
          !accessBlocked && (
            <button
              type="button"
              className="dp-secondary-button si-more"
              disabled={loadingOlder}
              onClick={loadOlder}
            >
              {loadingOlder
                ? 'Loading…'
                : 'Load older messages'}
            </button>
          )}

        {loading && (
          <div className="si-thread-loading">
            <Loader2
              size={20}
              className="si-spin"
            />

            Loading conversation…
          </div>
        )}

        {detailError && (
          <div
            className="si-error"
            role="alert"
          >
            {detailError}

            {!accessBlocked && (
              <button
                type="button"
                className="dp-secondary-button"
                onClick={() =>
                  refreshRef.current()
                }
              >
                Retry
              </button>
            )}
          </div>
        )}

        {!loading &&
          !messages.length &&
          !detailError && (
            <div className="dp-chat-message-empty">
              <MessageCircle size={30} />

              <p>
                No messages in this conversation.
              </p>
            </div>
          )}

        {!accessBlocked && (
          <HandoverMarkers
            events={markerGroups.get(null)}
          />
        )}

        {!accessBlocked &&
          messages.map(message => {
            const inbound =
              message.direction === 'inbound' ||
              message.role === 'customer' ||
              message.role === 'visitor';

            const label =
              message.role === 'assistant'
                ? 'AI Assistant'
                : message.role === 'agent'
                  ? 'Human'
                  : inbound
                    ? customerName(current)
                    : message.role || 'Message';

            const canResend =
              canSendMessageType(gates, message.message_type) &&
              message.role === 'agent' &&
              [
                'failed',
                'unknown',
              ].includes(
                message.delivery_state
              ) &&
              !alreadyResent.has(
                message.id
              );

            return (
              <Fragment key={message.id}>
              <article
                className={`dp-chat-message-bubble ${
                  inbound
                    ? ''
                    : 'outbound'
                }`}
              >
                <small
                  className={`si-message-role ${
                    message.role === 'assistant'
                      ? 'ai'
                      : ''
                  }`}
                >
                  {message.role === 'assistant' && (
                    <Bot size={12} />
                  )}

                  {message.role === 'agent' && (
                    <UserRound size={12} />
                  )}

                  {label}
                </small>

                {message.attachment?.id ? (
                  <ChatAttachment
                    key={message.attachment.id}
                    attachment={message.attachment}
                    messageId={message.id}
                    seq={message.seq}
                    download={downloadMedia}
                    refreshMessage={refreshMediaMessage}
                  />
                ) : isMediaMessage(message) ? (
                  <div className="bb-chat-media-status">Media unavailable.</div>
                ) : null}

                {messageCaption(message) ? <p>{messageCaption(message)}</p> :
                  !isMediaMessage(message) && message.message_type !== 'text'
                    ? <p>{`[${message.message_type || 'Message'}]`}</p> : null}

                <div className="si-message-footer">
                  <time>
                    {dateText(
                      message.created_at
                    )}
                  </time>

                  {!inbound && (
                    <DeliveryStatus
                      state={
                        message.delivery_state
                      }
                    />
                  )}
                </div>

                {canResend && (
                  <button
                    type="button"
                    className="si-resend"
                    disabled={Boolean(busy)}
                    onClick={() =>
                      openConfirmation(
                        'resend',
                        message
                      )
                    }
                  >
                    <RotateCcw size={12} />

                    Resend
                  </button>
                )}
              </article>

              <HandoverMarkers
                events={
                  markerGroups.get(
                    message.id
                  )
                }
              />

              </Fragment>
            );
          })}
      </section>

      {/* SEND ERRORS */}

      {sendError && (
        <p
          className="dp-chat-send-error"
          role="alert"
        >
          {sendError}
        </p>
      )}

      {!accessBlocked && composeNotice && selectedDetail && <div className="dp-chat-send-error" role="status">{composeNotice}</div>}
      {gates.templates && <TemplateComposer key={selectedDetail.endpoint_id} endpointId={selectedDetail.endpoint_id} load={loadTemplates} onSend={sendTemplate} busy={Boolean(busy)} forceOpen={!gates.text} retryRef={templateRetryRef} onTypingChange={changeTyping} onStopTyping={stopTyping} />}

      {/* CLOSED CONVERSATION */}

      {isClosed && (
        <div className="si-closed-banner">
          This conversation is closed.
          Reopen it from the conversation menu
          to reply.
        </div>
      )}

      {/* HUMAN CONTROL REQUIRED */}

      {!accessBlocked &&
        selectedDetail &&
        !isClosed &&
        !isHuman && (
          <div className="si-composer-lock">

            <span className="si-composer-lock-icon">
              {isAI ? (
                <Bot size={19} />
              ) : (
                <Lock size={17} />
              )}
            </span>

            <div>
              <strong>
                {isAI
                  ? 'AI is handling this conversation'
                  : mode === 'awaiting_human'
                    ? 'Waiting for a team member'
                    : 'Human mode is required'}
              </strong>

              <small>
                {canReplyPermission ? HUMAN_MODE_REQUIRED : 'You do not have permission to reply.'}
              </small>
            </div>

            {!isHuman && canReplyPermission && (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() =>
                  openConfirmation('human')
                }
              >
                <UserRound size={14} />

                Take over
              </button>
            )}
          </div>
        )}

      {/* STRICT COMPOSER PERMISSIONS */}
      {!accessBlocked && selectedFile && (
        <div className="dp-chat-file-preview">
          <ChatSelectedFile file={selectedFile} disabled={Boolean(busy)} busy={busy === 'send'} onRemove={() => {
            setSelectedFile(null);
            setSendError('');
          }} />
        </div>
      )}

      {!accessBlocked && (
        <form
          className={`dp-chat-compose ${
            !canReply
              ? 'si-compose-disabled'
              : ''
          }`}
          onSubmit={send}
        >
          <input
            type="file"
            ref={fileInputRef}
            hidden
            disabled={!gates.attachments || Boolean(busy)}
            onChange={event => {
              const next = event.target.files?.[0];
              event.target.value = '';
              if (!next || !latestCanSend(fileKind(next))) return;
              if (!next.size) { setSendError('Choose a non-empty file.'); return; }
              setSelectedFile(next);
              setSendError('');
            }}
          />
          {gates.attachments && <button type="button" className="dp-chat-attach-button" aria-label="Attach media" title="Attach media"
            disabled={Boolean(busy)} onClick={() => fileInputRef.current?.click()}>
            <Paperclip size={19} />
          </button>}
          <input
            type="text"
            placeholder={
              selectedFile && canEditDraft ? 'Add a caption (optional)…' : composerPlaceholder
            }
            aria-label="Reply message"
            maxLength={4096}
            value={draft}
            disabled={
              !canEditDraft ||
              Boolean(busy)
            }
            onChange={event => {
              if (!latestCanSend(selectedFile ? fileKind(selectedFile) : 'text')) {
                return;
              }

              const value =
                event.target.value;

              setDraft(value);

              if (sendError) {
                setSendError('');
              }

              changeTyping(value);
            }}
            onBlur={stopTyping}
          />

          <button
            type="submit"
            className="dp-chat-send-button"
            aria-label="Send reply"
            disabled={
              !canEditDraft ||
              Boolean(busy) ||
              (!draft.trim() && !selectedFile)
            }
          >
            {busy === 'send' ? (
              <Loader2
                size={18}
                className="si-spin"
              />
            ) : !canReply ? (
              <Lock size={16} />
            ) : (
              <Send size={18} />
            )}
          </button>
        </form>
      )}

      {/* CONFIRMATION POPUP */}

      {confirmation &&
        modalContent && (
          <Modal
            title={modalContent.title}
            description={
              modalContent.description
            }
            onClose={closeConfirmation}
            error={confirmError}
            footer={
              <div className="si-modal-actions">

                <button
                  type="button"
                  className="dp-secondary-button"
                  disabled={Boolean(busy)}
                  onClick={closeConfirmation}
                >
                  Cancel
                </button>

                <button
                  type="button"
                  className={
                    modalContent.danger
                      ? 'si-danger-button'
                      : 'dp-primary-button'
                  }
                  disabled={Boolean(busy)}
                  onClick={confirmAction}
                >
                  {busy ? (
                    <>
                      <Loader2
                        size={16}
                        className="si-spin"
                      />

                      Processing…
                    </>
                  ) : (
                    modalContent.button
                  )}
                </button>
              </div>
            }
          >
            {modalContent.danger && (
              <div className="si-delete-warning">

                <span className="si-delete-icon">
                  <Trash2 size={25} />
                </span>

                <div>
                  <strong>
                    {customerName(current)}
                  </strong>

                  <p>
                    {modalContent.warning}
                  </p>
                </div>
              </div>
            )}
          </Modal>
        )}
    </div>
  );
}

/* ==========================================
   MAIN CHATS PAGE
========================================== */

function selectedWorkspaceId(user) {
  return user?.selected_workspace_id || user?.active_workspace_id ||
    user?.current_workspace_id || user?.current_workspace?.id || '';
}

export default function ChatsPage() {
  const { user } = useAuth();
  const selectedWorkspace = selectedWorkspaceId(user);
  const memberships = Array.isArray(user?.workspaces)
    ? user.workspaces.map(item => `${item.workspace_id || item.id || item.workspace?.id || ''}:${item.role || ''}`).sort().join(',')
    : '';
  return <ChatsWorkspaceGate key={JSON.stringify([user?.id, selectedWorkspace, memberships])}
    user={user} selectedWorkspace={selectedWorkspace} />;
}

function ChatsWorkspaceGate({ user, selectedWorkspace }) {
  const [context, setContext] = useState(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setContext(null);
    setError('');
    resolveChatWorkspace(selectedWorkspace, controller.signal).then(result => {
      if (!controller.signal.aborted) setContext(result);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(apiError(failure));
    });
    return () => controller.abort();
  }, [selectedWorkspace, revision]);

  const api = useMemo(() => context ? createChatsApi(context.id) : null, [context]);
  if (!context || !api) return <div className="dp-chats-screen">
    {error ? <div className="si-error" role="alert">{error} <button type="button" className="dp-secondary-button" onClick={() => setRevision(n => n + 1)}>Retry</button></div>
      : <div className="dp-chat-loading" role="status">Checking workspace…</div>}
  </div>;

  const info = context.info;
  const workspace = info?.workspace || info;
  const membership = Array.isArray(user?.workspaces)
    ? user.workspaces.find(item => (item.workspace_id || item.id || item.workspace?.id) === context.id)
    : null;
  const role = String(info?.my_role || workspace?.my_role || info?.membership?.role ||
    membership?.role || info?.role || workspace?.role ||
    (selectedWorkspace === context.id ? user?.workspace_role || user?.current_workspace?.role : '') || user?.role || '').toLowerCase();
  const permissions = info?.permissions ?? workspace?.permissions ?? membership?.permissions;
  const canReplyPermission = Array.isArray(permissions)
    ? permissions.includes('conversations:reply')
    : ['owner', 'admin', 'agent'].includes(role);

  return <WorkspaceInbox key={context.id} api={api} workspaceRole={role}
    canReplyPermission={canReplyPermission} user={user} />;
}

function WorkspaceInbox({ api, workspaceRole, canReplyPermission, user }) {
  const [params, setParams] =
    useSearchParams();

  const endpoint =
    params.get('endpoint_id') || '';

  const selectedId =
    params.get('conversation_id') || '';

const {
  Notice,
} = useNotice(); 

  const [rows, setRows] =
    useState([]);

  const [channel, setChannel] =
    useState('all');

  const [search, setSearch] =
    useState(''); 

  const [filters, setFilters] =
    useState(EMPTY_FILTERS);

  const [nextCursor, setNextCursor] =
    useState(null);

  const [loading, setLoading] =
    useState(true);

  const [loadingMore, setLoadingMore] =
    useState(false);

  const [listError, setListError] =
    useState('');

  const [refresh, setRefresh] =
    useState(0);

  const listGeneration =
    useRef(0);

  const pageDepth = useRef(1);

  const [debouncedSearch, setDebouncedSearch] =
    useState('');

  const [loadedKey, setLoadedKey] =
    useState('');

  useEffect(() => {
    const timer = setTimeout(
      () => setDebouncedSearch(
        search.trim()
      ),
      300
    );

    return () => clearTimeout(timer);

  }, [search]);

  const moreLock =
    useRef(false);

  const listWake =
    useRef(() => {});

  const canManage =
    ['owner', 'admin'].includes(
      workspaceRole
    ) &&
    user?.is_superadmin !== true;

  /* ========================================
     SELECT CONVERSATION
  ======================================== */

  const selectConversation =
    useCallback(
      id => {
        setParams(previous => {
          const next =
            new URLSearchParams(
              previous
            );

          if (id) {
            next.set(
              'conversation_id',
              id
            );
          } else {
            next.delete(
              'conversation_id'
            );
          }

          return next;
        });
      },
      [setParams]
    );

  const refreshList = useCallback(
    () => {
      listWake.current();
    },
    []
  );

  const updateRow = useCallback(
    incoming => {
      if (!incoming?.id) return;

      const safe =
        sanitizeListRow(incoming);

      setRows(previous =>
        previous.map(row =>
          row.id === safe.id
            ? mergeListRow(row, safe)
            : row
        )
      );
    },
    []
  );

  function handleDeleted(id) {
    invalidateGeneration(
      listGeneration
    );

    setRows(previous =>
      previous.filter(
        row => row.id !== id
      )
    );

    selectConversation('');

    setRefresh(
      previous => previous + 1
    );
  }

  /* ========================================
     SERVER FILTER QUERY
  ======================================== */

  const query = useMemo(
    () => ({

      endpoint_id:
        endpoint || undefined,

      search:
        debouncedSearch || undefined,

      channel:
        channel === 'all'
          ? undefined
          : channel,

      status:
        filters.status || undefined,

      control_mode:
        filters.controlMode || undefined,

      assigned:
        filters.assigned || undefined,

      unread:
        filters.unread || undefined,

    }),
    [
      endpoint,
      debouncedSearch,
      channel,
      filters,
    ]
  );

  const queryKey =
    JSON.stringify(query);

  const listPending =
    loading ||
    loadedKey !== queryKey ||
    search.trim() !== debouncedSearch;

  useEffect(() => {

    const controller =
      new AbortController();

    const generation =
      ++listGeneration.current;

    let active = true;
    let running = false;
    let rerun = false;
    let timer;

    pageDepth.current = 1;

    moreLock.current = false;

    setRows([]);
    setNextCursor(null);
    setLoading(true);
    setLoadingMore(false);
    setListError('');

    const valid = () =>
      active &&
      generation === listGeneration.current;

    async function load() {
      if (!valid()) return;

      clearTimeout(timer);

      if (running) {
        rerun = true;
        return;
      }

      running = true;
      moreLock.current = true;

      try {
        const rowsById = new Map();
        const cursors = new Set();

        let cursor;

        const depth =
          pageDepth.current;

        for (
          let n = 0;
          n < depth;
          n++
        ) {
          const data =
            await api.list({

              ...query,

              cursor,

              limit: PAGE_SIZE,

              signal:
                controller.signal,
            });

          if (!valid()) return;

          getItems(data).forEach(row => {
            if (row.id) {
              rowsById.set(
                row.id,
                sanitizeListRow(row)
              );
            }
          });

          cursor =
            data.next_cursor || null;

          if (!cursor) break;

          if (cursors.has(cursor)) {
            throw new Error(
              'Repeated conversation cursor. Refresh the inbox.'
            );
          }

          cursors.add(cursor);
        }

        if (!valid()) return;

        setRows([
          ...rowsById.values(),
        ]);

        setNextCursor(cursor);

        setListError('');

      } catch (error) {
        if (!valid()) return;

        if (isAccessError(error)) {
          setRows([]);
          setNextCursor(null);
        }

        if (
          Number(error?.status) === 400
        ) {
          pageDepth.current = 1;
          setNextCursor(null);
        }

        setListError(
          apiError(error)
        );

      } finally {

        running = false;

        if (valid()) {

          moreLock.current = false;

          setLoading(false);

          setLoadingMore(false);

          setLoadedKey(queryKey);

          const delay =
            document.visibilityState === 'visible'
              ? LIST_INTERVAL
              : HIDDEN_INTERVAL;

          timer = setTimeout(
            load,
            rerun ? 0 : delay
          );

          rerun = false;
        }
      }
    }

    function wake() {
      clearTimeout(timer);
      load();
    }

    function onVisible() {
      if (
        document.visibilityState === 'visible'
      ) {
        wake();
      }
    }

    listWake.current = wake;

    load();

    window.addEventListener(
      'focus',
      wake
    );

    window.addEventListener(
      'online',
      wake
    );

    document.addEventListener(
      'visibilitychange',
      onVisible
    );

    return () => {

      active = false;

      invalidateGeneration(
        listGeneration
      );

      controller.abort();

      clearTimeout(timer);

      window.removeEventListener(
        'focus',
        wake
      );

      window.removeEventListener(
        'online',
        wake
      );

      document.removeEventListener(
        'visibilitychange',
        onVisible
      );

      listWake.current = () => {};
    };

  }, [
    api,
    query,
    queryKey,
    refresh,
  ]);

  function loadMore() {
    if (
      listPending ||
      !nextCursor ||
      moreLock.current
    ) {
      return;
    }

    pageDepth.current += 1;

    setLoadingMore(true);

    listWake.current();
  }

  /*
   * Search, channel and ordering are server-side.
   * The remaining state checks prevent a row
   * updated by the open detail panel from
   * appearing in an incompatible status queue.
   */

  const visible = listPending

    ? []

    : rows.filter(row =>

        (
          !filters.controlMode ||
          row.control_mode ===
            filters.controlMode
        ) &&

        (
          !filters.status ||
          row.status === filters.status
        )
      );

  const selectedRow =
    rows.find(
      row => row.id === selectedId
    );

  function updateFilter(key, value) {
    setFilters(previous => ({
      ...previous,

      [key]: value,
    }));
  }

  function resetFilters() {
    setFilters({
      ...EMPTY_FILTERS,
    });

    setChannel('all');

    setSearch('');
  }

  function showAllInboxes() {
    setParams(previous => {
      const next =
        new URLSearchParams(previous);

      next.delete('endpoint_id');

      next.delete('conversation_id');

      return next;
    });

    setChannel('all');
  }

  /* ========================================
     MAIN UI
  ======================================== */

  return (
    <div className="dp-chats-screen">

      {Notice}

      <div
        className={`dp-chat-layout ${
          selectedId
            ? 'has-chat-selection'
            : ''
        }`}
      >
        {/* LEFT SIDEBAR — ORIGINAL DESIGN */}

        <aside className="dp-chat-list">

          <div className="dp-chat-list-heading">
            <h2>Chats</h2>

            <button
              type="button"
              className="dp-secondary-button si-refresh-button"
              aria-label="Refresh conversations"
              disabled={loading}
              onClick={() =>
                setRefresh(
                  previous => previous + 1
                )
              }
            >
              <RefreshCw
                size={15}
                className={
                  loading
                    ? 'si-spin'
                    : ''
                }
              />

              Refresh
            </button>
          </div>

          {endpoint && (
            <div className="si-filter-banner">

              <span>
                Showing selected channel inbox
              </span>

              <button
                type="button"
                onClick={showAllInboxes}
              >
                Show all inboxes
              </button>
            </div>
          )}

          {/* Search + compact filter icon */}

          <div className="dp-chat-search-area si-search-area">

            <label className="dp-chat-search">
              <Search size={17} />

              <input
                type="search"
                maxLength={100}
                placeholder="Search customer name or phone"
                value={search}
                onChange={event =>
                  setSearch(
                    event.target.value
                  )
                }
              />
            </label>

            <InboxFilters
              filters={filters}
              onChange={updateFilter}
              onReset={resetFilters}
            />
          </div>

          {/* Original underline-style tabs */}

          <div
            className="dp-chat-channel-tabs"
            aria-label="Chat channels"
          >
            {CHANNELS.map(item => (
              <button
                type="button"
                key={item.value}
                className={
                  channel === item.value
                    ? 'active'
                    : ''
                }
                aria-pressed={
                  channel === item.value
                }
                onClick={() =>
                  setChannel(
                    item.value
                  )
                }
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"

            className="si-waiting-toggle"

            aria-pressed={
              filters.controlMode ===
                'awaiting_human'
            }

            onClick={() =>
              setFilters(previous => ({

                ...previous,

                controlMode:
                  previous.controlMode === 'awaiting_human'
                    ? ''
                    : 'awaiting_human',

                status:
                  previous.controlMode === 'awaiting_human'
                    ? previous.status
                    : 'active',

              }))
            }
          >
            <Clock size={15} />

            Waiting for human
          </button>

          {/* CONVERSATIONS */}

          <div className="dp-chat-rows">

            {listError && (
              <div
                className="si-error"
                role="alert"
              >
                {listError}
              </div>
            )}

            {listPending && (
              <div className="dp-chat-loading">
                Loading conversations…
              </div>
            )}

            {!listPending &&
              !visible.length &&
              !listError && (
                <div className="dp-chat-empty-list">

                  <MessageCircle size={32} />

                  <h3>
                    No conversations
                  </h3>

                  <p>
                    No conversations match
                    your selected filters.
                  </p>
                </div>
              )}

            {visible.map(row => (
              <button
                type="button"
                key={row.id}
                className={`dp-chat-row ${
                  row.id === selectedId
                    ? 'active'
                    : ''
                }`}
                onClick={() =>
                  selectConversation(
                    row.id
                  )
                }
              >
                <span className="dp-chat-avatar">
                  {customerName(row)
                    .charAt(0)
                    .toUpperCase()}
                </span>

                <span className="dp-chat-row-copy">

                  <strong>
                    {customerName(row)}
                  </strong>

                  {/* Masked number only */}

                  {row.customer?.phone_masked && (
                    <small className="si-masked-phone">
                      {row.customer.phone_masked}
                    </small>
                  )}

                  <small>
                    {row.last_message?.text ||
                      channelName(
                        row.channel
                      )}
                  </small>
                </span>

                <span className="dp-chat-row-meta">

                  <small>
                    {row.status}
                  </small>

                  {row.control_mode === 'awaiting_human' && (
                    <small className="si-waiting-label">
                      Waiting
                    </small>
                  )}

                  {Number(
                    row.unread_count
                  ) > 0 && (
                    <span className="si-unread">
                      {row.unread_count}
                    </span>
                  )}
                </span>
              </button>
            ))}

            {!listPending && nextCursor && (
              <button
                type="button"
                className="dp-secondary-button si-more"
                disabled={loadingMore}
                onClick={loadMore}
              >
                {loadingMore
                  ? 'Loading…'
                  : 'Load more conversations'}
              </button>
            )}
          </div>
        </aside>

        {/* RIGHT CHAT PANEL */}

        <main className="dp-chat-conversation">

          {selectedId ? (
            <ConversationPanel
              key={`${user?.id || ''}:${selectedId}`}
              api={api}
              canReplyPermission={canReplyPermission}

              conversationId={
                selectedId
              }

              listRow={
                selectedRow
              }

              canManage={canManage}

              canClaim={
                workspaceRole === 'agent' &&
                user?.is_superadmin !== true
              }

              userId={user?.id}

              onBack={() =>
                selectConversation('')
              }

              onUpdate={
                updateRow
              }

              onRefreshList={
                refreshList
              }

              onDeleted={
                handleDeleted
              }
            />
          ) : (
            <div className="dp-chat-placeholder">

              <div className="dp-chat-placeholder-icon">
                <MessageCircle size={32} />
              </div>

              <h3>
                Select a conversation
              </h3>

              <p>
                View customer messages
                and respond from one inbox.
              </p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}