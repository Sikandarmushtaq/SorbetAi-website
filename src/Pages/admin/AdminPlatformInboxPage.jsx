import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Globe,
  Headset,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Paperclip,
  Phone,
  RefreshCw,
  Search,
  Send,
  SlidersHorizontal,
  User,
  X,
} from "lucide-react";
import { FiInstagram as Instagram } from "react-icons/fi";
import { useAdminToast } from "../../components/admin/AdminToastProvider";
import { Modal } from "../../components/dashboard/common/DashboardUI";
import {
  ChatMessageMedia,
  ChatSelectedFile,
} from "../../components/dashboard/common/ChatAttachment";
import {
  isMediaMessage,
  messageCaption,
  mergeMessageAttachments,
  mediaRefreshQuery,
} from "../../components/dashboard/common/chatMedia";
import useMessageUndo, { DELETE_FOR_ME_CONFIRMATION, undoFailure } from "../../components/dashboard/common/useMessageUndo";
import { applyChangedMessages, protectRevision, sanitizeDeleted, messageActionPermissions, revisionError, DELETED_MESSAGE_TEXT } from "../../components/dashboard/common/messageRevisions";
import MessageActions, { RestoredDrafts } from "../../components/dashboard/common/MessageActions";
import VoiceRecorder from "../../components/dashboard/common/VoiceRecorder";
import { acceptFiles, canPickFile, draftRules, draftProblem, fileProblem, mediaKinds, newStaffAttempt, restoredFile, sendStaffDraft, staffMediaError, textSize } from "../../components/dashboard/common/staffMedia";
import TemplateComposer from "../../components/dashboard/common/TemplateComposer";
import {
  composerCapabilities,
  canSendMessageType,
  composerNotice,
  mergeComposerAction,
} from "../../components/dashboard/common/composerCapabilities";
import { useAuth } from "../../context/AuthContext";
import { getPlatformWorkspace } from "../../services/admin/platformBrain/platform.api";
import useConversationTyping from "../../components/dashboard/common/useConversationTyping";
import useStaffTyping from "../../components/dashboard/common/useStaffTyping";
import useInboxReadReceipt from "../../components/dashboard/common/useInboxReadReceipt";
import { inboxPreview, inboxPreviewTime } from "../../components/dashboard/common/inboxReadReceipt";
import {
  platformConversations as chats,
  platformChannels,
} from "../../services/admin/platformCommunication/api";
import "./AdminPlatformInboxPage.css";

const EMPTY_FILTERS = {
  status: "",
  control_mode: "",
  assigned: "",
  unread: "",
  channel: "",
};
const LABELS = {
  ai_active: "AI active",
  human_active: "Human active",
  ai_paused: "AI paused",
  awaiting_human: "Awaiting human",
  active: "Open",
  closed: "Closed",
  customer: "Customer",
  assistant: "AI assistant",
  agent: "Admin",
  business_echo: "Business",
};
const label = (value) =>
  LABELS[value] || String(value || "Unknown").replaceAll("_", " ");
const errorText = (error) =>
  (error?.staffMessage || staffMediaError(error)) || (
  ["CONVERSATION_409_VERSION", "CONVERSATION_409_VERSION_CONFLICT"].includes(error?.code)
    ? "The conversation changed. Review the latest conversation and retry."
    : [
        error?.message,
        ...(Array.isArray(error?.errors)
          ? error.errors.map(
              (item) => `${item.field || "Field"}: ${item.message}`,
            )
          : []),
      ]
        .filter(Boolean)
        .join(" · ") || "Request failed. Please try again.");
const rows = (response) => {
  if (!Array.isArray(response?.items))
    throw new Error("Invalid list response.");
  return response.items;
};
const channelName = value => ({ webchat: "Website chat", whatsapp: "WhatsApp", messenger: "Messenger", instagram: "Instagram" }[value] || label(value));
const ChannelIcon = ({ channel, size = 13 }) => {
  const Icon = ({ webchat: Globe, whatsapp: Phone, messenger: MessageCircle, instagram: Instagram })[channel] || MessageCircle;
  return <Icon size={size}/>;
};
const nameOf = (customer) => customer?.display_name || customer?.phone_masked || customer?.phone_e164 || "Customer";
const initials = (name) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "V";
const adminName = (user) =>
  [user.first_name, user.last_name].filter(Boolean).join(" ") ||
  user.email ||
  "Admin";
const dateOf = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};
const timeOf = (value) =>
  dateOf(value)?.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  }) || "";
const dayOf = (value) =>
  dateOf(value)?.toLocaleDateString([], {
    day: "numeric",
    month: "short",
    year: "numeric",
  }) || "";
const uid = () => crypto.randomUUID();
const mergeMessages = (old, next) => {
  const map = new Map(old.map((item) => [item.id, item]));
  next.forEach((incoming) => {
    let item = incoming;
    if (!item?.id) return;
    const previous = map.get(item.id);
    item = protectRevision(previous, item);
    map.set(item.id, sanitizeDeleted({
      ...previous,
      ...item,
      ...mergeMessageAttachments(previous, item),
    }));
  });
  return [...map.values()].sort((a, b) => a.seq - b.seq);
};
const eventKey = (event) => `${event.type}:${event.at_seq}:${event.at}`;
const mergeEvents = (old, next) =>
  [
    ...new Map(
      [...old, ...next].map((event) => [eventKey(event), event]),
    ).values(),
  ].sort((a, b) => a.at_seq - b.at_seq);

function Avatar({ name, small = false }) {
  return (
    <span
      aria-hidden="true"
      className={`pib-avatar${small ? " pib-avatar-small" : ""}`}
    >
      {initials(name)}
    </span>
  );
}
function Status({ mode, status }) {
  const value = status === "closed" ? "closed" : mode;
  return (
    <span className={`pib-status pib-status-${value || "unknown"}`}>
      <i />
      {label(value)}
    </span>
  );
}
function ErrorLine({ error }) {
  return error ? (
    <div className="pib-error" role="alert">
      {error}
    </div>
  ) : null;
}
function IconButton({ title, icon: Icon, children, ...props }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      className="pib-icon-button"
      {...props}
    >
      <Icon size={18} aria-hidden="true" />
      {children}
    </button>
  );
}

function useActions() {
  const toast = useAdminToast();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState(null);
  const run = useCallback(
    async (fn, success) => {
      if (lock.current) return false;
      lock.current = true;
      setBusy(true);
      setError("");
      try {
        await fn();
        if (success) toast.success(success);
        return true;
      } catch (failure) {
        const reason = errorText(failure);
        setError(reason);
        toast.error(reason);
        return false;
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
    [toast],
  );
  const ask = (question, fn, success) =>
    setConfirmation({ question, fn, success });
  const dialog = confirmation && (
    <Modal
      title="Confirm action"
      description={confirmation.question}
      onClose={() => setConfirmation(null)}
      footer={
        <>
          <button
            type="button"
            className="pib-modal-cancel"
            onClick={() => setConfirmation(null)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="pib-modal-confirm"
            onClick={() => {
              const next = confirmation;
              setConfirmation(null);
              run(next.fn, next.success);
            }}
          >
            Confirm
          </button>
        </>
      }
    />
  );
  return { busy, error, run, ask, dialog };
}

function CustomerPanel({ detail, assignees, onClose }) {
  const customer = detail.customer;
  const assigned = assignees.find(
    (item) => item.user_id === detail.assigned_user_id,
  );
  return (
    <aside className="pib-details" aria-label="Customer details">
      <div className="pib-details-heading">
        <h3>Customer details</h3>
        <IconButton title="Close customer details" icon={X} onClick={onClose} />
      </div>
      <div className="pib-profile">
        <Avatar name={nameOf(customer)} />
        <strong>{nameOf(customer)}</strong>
        <span>{channelName(detail.channel)}</span>
      </div>
      <dl className="pib-contact-list">
        <div>
          <User size={17} />
          <div>
            <dt>Full name</dt>
            <dd>{customer?.display_name || "Not provided"}</dd>
          </div>
        </div>
        <div>
          <Mail size={17} />
          <div>
            <dt>Email address</dt>
            <dd>{customer?.email || "Not provided"}</dd>
          </div>
        </div>
        <div>
          <Phone size={17} />
          <div>
            <dt>Phone number</dt>
            <dd>{customer?.phone_e164 || "Not provided"}</dd>
          </div>
        </div>
        <div>
          <Headset size={17} />
          <div>
            <dt>Assigned to</dt>
            <dd>
              {assigned
                ? adminName(assigned)
                : detail.assigned_user_id
                  ? "Assigned admin"
                  : "Unassigned"}
            </dd>
          </div>
        </div>
        <div>
          <Globe size={17} />
          <div>
            <dt>Channel</dt>
            <dd>{channelName(detail.channel)}</dd>
          </div>
        </div>
      </dl>
      {detail.handover_context && (
        <div className="pib-context">
          <h4>Handover context</h4>
          <p>
            {typeof detail.handover_context === "string"
              ? detail.handover_context
              : JSON.stringify(detail.handover_context, null, 2)}
          </p>
        </div>
      )}
    </aside>
  );
}

function MessageBubble({
  item,
  gates,
  busy,
  downloadMedia,
  refreshMediaMessage,
  onResend,
  onUndo,
  onDelete,
  undoSeconds, userId, onMutate, onRevisions,
}) {
  const outbound = item.direction === "outbound";
  if (item.is_notice) return <div className="pib-event">{item.deleted_at ? DELETED_MESSAGE_TEXT : item.text}<MessageActions seconds={0} busy={busy} message={item} gates={gates} userId={userId} canReply canManage onDelete={() => onDelete(item)} onRevisions={signal => onRevisions(item, signal)} /></div>;
  return (
    <div
      className={`pib-message-row ${outbound ? "pib-outbound" : "pib-inbound"}`}
    >
      {!outbound && (
        <span className="pib-message-avatar">
          <User size={15} />
        </span>
      )}
      <article
        className={`pib-bubble${item.role === "assistant" ? " pib-ai-bubble" : ""}`}
      >
        <div className="pib-bubble-author">
          {item.role === "assistant" && <Bot size={14} />} {label(item.role)}
        </div>
        {!item.deleted_at && isMediaMessage(item) && (
          <ChatMessageMedia
            message={item}
            download={downloadMedia}
            refreshMessage={refreshMediaMessage}
          />
        )}
        {item.deleted_at ? <div className="bb-message-deleted">{DELETED_MESSAGE_TEXT}</div> : messageCaption(item) && (
          <div className="pib-message-text">{messageCaption(item)}</div>
        )}
        {!item.deleted_at && !isMediaMessage(item) &&
          !item.text &&
          item.message_type &&
          item.message_type !== "text" && (
            <span className="pib-media-note">{label(item.message_type)}</span>
          )}
        <div className="pib-bubble-meta">
          <time dateTime={item.created_at}>{timeOf(item.created_at)}</time>
          {item.edited_at && !item.deleted_at && <span className="bb-message-revision-label">edited</span>}
          {outbound && item.delivery_state && (
            <span
              className={
                ["failed", "unknown"].includes(item.delivery_state)
                  ? "pib-failed"
                  : ""
              }
            >
              {["sent", "delivered", "read"].includes(item.delivery_state) && (
                <Check size={12} />
              )}{" "}
              {item.delivery_state === "queued" && item.undo_until ? "Sending" : label(item.delivery_state)}
            </span>
          )}
        </div>
        {!item.deleted_at && canSendMessageType(gates, item.message_type) &&
          item.role === "agent" &&
          outbound &&
          ["failed", "unknown"].includes(item.delivery_state) && (
            <button
              type="button"
              className="pib-resend"
              disabled={busy}
              onClick={() => onResend(item.id)}
            >
              Retry message
            </button>
          )}
        <MessageActions seconds={undoSeconds} busy={busy} message={item} gates={gates} userId={userId} canReply canManage onUndo={() => onUndo(item)} onDelete={() => onDelete(item)} onMutate={(action, text) => onMutate(item, action, text)} onRevisions={signal => onRevisions(item, signal)} />
      </article>
    </div>
  );
}

function Thread({ id, userId, assignees, onChanged, onDeleted, onBack, visitorTyping, onVisitorTypingPoll }) {
  const a = useActions();
  const toast = useAdminToast();
  const [detail, setDetail] = useState(null);
  const [messages, setMessages] = useState([]);
  const [events, setEvents] = useState([]);
  const [more, setMore] = useState(false);
  const [text, setText] = useState("");
  const [file, setFile] = useState(null);
  const [recoveredDrafts, setRecoveredDrafts] = useState([]);
  const [restoredTemplate, setRestoredTemplate] = useState(null);
  const clearRestoredTemplate = useCallback(() => setRestoredTemplate(null), []);
  const hiddenMessages = useRef(new Set());
  const [uploadedFile, setUploadedFile] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [pollError, setPollError] = useState("");
  const [controlNotice, setControlNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [olderLoading, setOlderLoading] = useState(false);
  const current = useRef({ messages: [], detail: null, eventCursor: 0 });
  const attempt = useRef(null);
  const templateRetryRef = useRef(null);
  const uploadController = useRef(null);
  const operation = useRef(false);
  const mounted = useRef(false);
  const version = useRef(0);
  const resend = useRef(new Map());
  const scrollRef = useRef(null);
  const fileRef = useRef(null);
  const scrollPlan = useRef({ bottom: true, prepend: null });

  const mergeVisible = useCallback((previous, incoming) =>
    mergeMessages(previous, incoming).filter(message => !hiddenMessages.current.has(message.id)), []);
  const updatePage = useCallback((page, history = false, prepend = false) => {
    if (!mounted.current) return;
    if (!prepend) onVisitorTypingPoll(id, page);
    const incoming = rows(page);
    const node = scrollRef.current;
    if (node && prepend)
      scrollPlan.current.prepend = {
        height: node.scrollHeight,
        top: node.scrollTop,
      };
    if (node && !prepend)
      scrollPlan.current.bottom =
        node.scrollHeight - node.clientHeight - node.scrollTop < 100;
    const previous = current.current.messages;
    const merged = applyChangedMessages(mergeVisible(previous, incoming), page.changed_messages, (old, next) => mergeMessages([old], [next])[0]);
    current.current.messages = merged;
    setMessages(merged);
    setEvents((old) => mergeEvents(old, page.handover_events || []));
    current.current.eventCursor = Math.max(
      current.current.eventCursor,
      page.event_cursor || 0,
    );
    if (history) setMore(page.has_more === true);
  }, [id, onVisitorTypingPoll, mergeVisible]);

  const clearRestrictedThread = useCallback(() => {
    version.current += 1;
    current.current = { messages: [], detail: null, eventCursor: 0 };
    setDetail(null);
    setMessages([]);
    setEvents([]);
    setMore(false);
    setText("");
    setFile(null);
    setUploadedFile(null);
    setUploadProgress(null);
    setControlNotice("");
    setRecoveredDrafts([]);
    setRestoredTemplate(null);
    attempt.current = null;
    templateRetryRef.current = null;
    uploadController.current?.abort();
  }, []);

  const downloadMedia = useCallback(
    (attachmentId, signal) => chats.download(id, attachmentId, signal),
    [id],
  );

  const refreshMediaMessage = useCallback(
    async (messageId, seq, signal) => {
      if (!mounted.current || operation.current || !current.current.detail)
        return;
      const requestVersion = version.current;
      try {
        const page = await chats.messages(
          id,
          mediaRefreshQuery(Number(seq)),
          signal,
        );
        if (
          !mounted.current ||
          signal?.aborted ||
          requestVersion !== version.current
        )
          return;
        const message = rows(page).find((item) => item.id === messageId);
        updatePage({ items: message ? [message] : [], changed_messages: page.changed_messages });
      } catch (failure) {
        if (
          mounted.current &&
          !signal?.aborted &&
          [401, 403, 404].includes(Number(failure?.status))
        ) {
          clearRestrictedThread();
          setPollError(errorText(failure));
        }
      }
    },
    [id, updatePage, clearRestrictedThread],
  );

  useLayoutEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const plan = scrollPlan.current;
    if (plan.prepend) {
      node.scrollTop =
        plan.prepend.top + node.scrollHeight - plan.prepend.height;
      plan.prepend = null;
    } else if (plan.bottom) node.scrollTop = node.scrollHeight;
  }, [messages, events, loading]);

  const applyConversationAction = useCallback(
    (incoming) => {
      const previous = current.current.detail;
      if (
        !mounted.current ||
        previous?.id !== id ||
        incoming?.id !== id ||
        !Number.isInteger(incoming.control_version) ||
        incoming.control_version < previous.control_version
      )
        return;
      const next = mergeComposerAction(previous, {
        ...incoming,
        customer: previous.customer,
      });
      current.current.detail = next;
      setDetail(next);
    },
    [id],
  );

  const refresh = useCallback(
    async (signal) => {
      const requestVersion = ++version.current;
      const valid = () =>
        mounted.current &&
        !signal?.aborted &&
        requestVersion === version.current;
      const response = await chats.get(id, signal);
      const next = response?.conversation || response;
      if (next?.id !== id) throw new Error("Conversation response did not match the selected thread.");
      if (!valid()) return;
      // Ignore a stale detail snapshot after an acknowledged control mutation.
      const previous = current.current.detail;
      const stale =
        previous?.id === id &&
        Number.isInteger(previous.control_version) &&
        Number.isInteger(next.control_version) &&
        next.control_version < previous.control_version;
      if (!stale) {
        current.current.detail = next;
        setDetail(next);
      }
      const last = current.current.messages.at(-1)?.seq;
      const page = await chats.messages(
        id,
        { ...(last != null ? { after_seq: last } : {}), limit: 50 },
        signal,
      );
      if (!valid()) return;
      updatePage(page, last == null);
      if (
        last != null &&
        current.current.messages.some(
          (item) =>
            item.direction === "outbound" &&
            ["queued", "sending", "sent", "delivered"].includes(
              item.delivery_state,
            ),
        )
      ) {
        const recent = await chats.messages(id, { limit: 50 }, signal);
        if (!valid()) return;
        updatePage(recent);
      }
      if (valid()) setPollError("");
    },
    [id, updatePage],
  );

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    let active = true;
    let timer;
    let delay = 4000;
    const tick = async () => {
      try {
        if (!document.hidden && !operation.current)
          await refresh(controller.signal);
        delay = 4000;
      } catch (failure) {
        if (active && !controller.signal.aborted) {
          if ([401, 403, 404].includes(Number(failure?.status)))
            clearRestrictedThread();
          setPollError(errorText(failure));
          delay = Math.min(delay * 2, 30000);
        }
      } finally {
        if (active) {
          setLoading(false);
          timer = setTimeout(tick, delay);
        }
      }
    };
    tick();
    return () => {
      active = false;
      mounted.current = false;
      controller.abort();
      uploadController.current?.abort();
      clearTimeout(timer);
    };
  }, [id, refresh, clearRestrictedThread]);

  const { markVisibleRead, readDenied } = useInboxReadReceipt({
    messages,
    enabled: detail?.id === id && !loading,
    scrollRef,
    canRead: () => mounted.current && !operation.current && current.current.detail?.id === id,
    sendRead: async throughSeq => {
      const result = await chats.read(id, throughSeq);
      return mounted.current && current.current.detail?.id === id && result?.conversation?.id === id ? result : null;
    },
    onRead: result => {
      const updated = result.conversation;
      if (Number(updated.control_version) >= Number(current.current.detail?.control_version)) {
        applyConversationAction(updated);
      } else if (current.current.detail?.id === id) {
        const next = { ...current.current.detail, unread_count: updated.unread_count, last_read_seq: updated.last_read_seq };
        current.current.detail = next;
        setDetail(next);
      }
      onChanged();
    },
    reloadHistory: async () => {
      if (!mounted.current || operation.current || current.current.detail?.id !== id) return false;
      operation.current = true;
      const requestVersion = ++version.current;
      try {
        const page = await chats.messages(id, { limit: 50 });
        if (!mounted.current || requestVersion !== version.current || current.current.detail?.id !== id) return false;
        current.current.messages = [];
        scrollPlan.current.bottom = true;
        updatePage(page, true);
        // updatePage checks the previous scroll geometry; the reloaded newest history should be visible.
        scrollPlan.current.bottom = true;
        return true;
      } finally {
        operation.current = false;
      }
    },
    onAccessError: (error, historyReload = false) => {
      if (mounted.current && (historyReload ? [401, 403, 404] : [401, 404]).includes(Number(error?.status))) {
        clearRestrictedThread();
        setPollError(errorText(error));
      }
    },
  });

  const active = detail?.status === "active";
  const gates = composerCapabilities(detail);
  const removeMessage = useCallback(messageId => {
    hiddenMessages.current.add(messageId);
    const next = current.current.messages.filter(item => item.id !== messageId);
    current.current.messages = next;
    setMessages(next);
  }, []);
  const updateUndoMessage = useCallback(message => {
    if (!mounted.current || !current.current.detail) return;
    const next = mergeVisible(current.current.messages, [message]);
    current.current.messages = next;
    setMessages(next);
  }, [mergeVisible]);
  const checkUndoMessage = useCallback(async (after_seq, signal) => {
    if (!mounted.current || !current.current.detail) throw new Error("Conversation unavailable");
    const revision = version.current;
    const page = await chats.messages(id, { after_seq, limit: 1 }, signal);
    if (signal?.aborted || !mounted.current || !current.current.detail || revision !== version.current) throw new Error("Stale history request");
    const next = applyChangedMessages(current.current.messages, page.changed_messages, (old, item) => mergeMessages([old], [item])[0]);
    if (next !== current.current.messages) { current.current.messages = next; setMessages(next); }
    return page;
  }, [id]);
  const undoState = useMessageUndo({ messages, seconds: gates.undoSeconds, active: gates.human,
    userId, canReply: gates.human, busy: a.busy, fetchMessage: checkUndoMessage,
    onRemove: removeMessage, onUpdate: updateUndoMessage });
  const human = gates.human;
  const canAccept = gates.accept;
  const canTakeover = gates.takeover;
  const rules = draftRules(gates, file, uploadedFile?.kind);
  const canEditDraft = rules.enabled;
  const draftError = draftProblem(rules, text);
  const canSubmit = file ? canPickFile(file, gates) && !draftError : gates.text && Boolean(text.trim()) && !draftError;
  const canAttach = mediaKinds(gates).length > 0;

  const sendTyping = useCallback(
    (value) => {
      if (
        value && (!mounted.current ||
        current.current.detail?.id !== id ||
        !composerCapabilities(current.current.detail).typing)
      )
        return Promise.resolve();
      return chats.typing(id, value);
    },
    [id],
  );
  const loadTemplates = useCallback(
    (endpointId, refresh) => platformChannels.templates(endpointId, refresh),
    [],
  );
  const { change: changeTyping, stop: stopTyping } = useStaffTyping({
    enabled: gates.typing && (canEditDraft || gates.templates) && !a.busy,
    send: sendTyping,
    onRejected: (error) => {
      if (
        Number(error?.status) === 409 &&
        mounted.current &&
        !operation.current
      ) {
        // Recheck authoritative control without surfacing each heartbeat error.
        refresh().catch(() => {});
      }
    },
  });

  function hasHumanControl() {
    const latest = current.current.detail;
    return (
      mounted.current &&
      latest?.id === id &&
      latest.status === "active" &&
      latest.control_mode === "human_active"
    );
  }

  function latestCanSend(type) {
    return (
      hasHumanControl() &&
      canSendMessageType(composerCapabilities(current.current.detail), type)
    );
  }

  const action = async (fn) => {
    operation.current = true;
    version.current += 1;
    stopTyping();
    try {
      const result = await fn();
      if (mounted.current) {
        applyConversationAction(result?.conversation);
        try {
          await refresh();
        } catch (failure) {
          if ([401, 403, 404].includes(Number(failure?.status)))
            clearRestrictedThread();
          setPollError(errorText(failure));
        }
        onChanged();
      }
    } catch (failure) {
      if ([401, 403, 404].includes(Number(failure?.status)) && mounted.current)
        clearRestrictedThread();
      if (Number(failure?.status) === 409 && mounted.current) {
        if (
          failure?.code === "CONVERSATION_409_NOT_SENDABLE" &&
          current.current.detail
        ) {
          const next = { ...current.current.detail, capabilities: null };
          current.current.detail = next;
          setDetail(next);
        }
        try {
          await refresh();
          onChanged();
        } catch (refreshError) {
          if ([401, 403, 404].includes(Number(refreshError?.status)))
            clearRestrictedThread();
          setPollError(errorText(refreshError));
        }
      }
      throw failure;
    } finally {
      operation.current = false;
    }
  };
  const change = (fn, success) => a.run(() => action(fn), success);
  const confirm = (question, fn, success) => {
    setMenuOpen(false);
    a.ask(question, () => action(fn), success);
  };
  // Read the latest detail at confirmation time, not when the modal opened.
  const changeControl = async (controlAction) => {
    const latest = current.current.detail;
    if (
      !mounted.current ||
      latest?.id !== id ||
      latest.status !== "active"
    ) {
      throw new Error("Refresh and open an active conversation.");
    }
    const mode = latest.control_mode;
    const allowed =
      controlAction === "takeover"
        ? mode !== "human_active"
        : controlAction === "accept"
          ? mode === "awaiting_human"
          : controlAction === "return-to-ai" && mode === "human_active";
    if (!allowed)
      throw new Error(
        "The conversation mode changed. Review the current actions.",
      );
    setControlNotice("");
    const result = await chats.control(
      id,
      controlAction,
      latest.control_version,
    );
    if (!mounted.current) return;
    const expectedMode =
      controlAction === "return-to-ai" ? "ai_active" : "human_active";
    const returned = result?.conversation || result;
    // Use the server's new version immediately. Never increment it locally.
    if (
      returned?.control_mode === expectedMode &&
      Number.isInteger(returned.control_version) &&
      returned.control_version > latest.control_version &&
      (returned.id == null || returned.id === id) &&
      (returned.channel == null || returned.channel === latest.channel)
    ) {
      const next = mergeComposerAction(latest, returned);
      current.current.detail = next;
      setDetail(next);
    } else {
      // If the response is incomplete, recover from the detail endpoint.
      await refresh();
      if (
        current.current.detail?.control_mode !== expectedMode ||
        !Number.isInteger(current.current.detail?.control_version) ||
        current.current.detail.control_version <= latest.control_version
      ) {
        throw new Error(
          "Control change could not be confirmed. Refresh before retrying.",
        );
      }
    }
    const inFlight = result?.in_flight_messages;
    if (
      controlAction === "takeover" &&
      Number.isInteger(inFlight) &&
      inFlight > 0
    ) {
      setControlNotice(
        `${inFlight} outbound ${inFlight === 1 ? "message was" : "messages were"} already on the way and could not be stopped.`,
      );
    }
  };
  const manualRefresh = () =>
    a.run(async () => {
      await refresh();
      onChanged();
    }, "Conversation refreshed.");
  const handleText = (value) => {
    if (!canEditDraft && value) return;
    setText(value);
    changeTyping(value);
  };

  function restoreUndoDraft(item, explicit = false) {
    if (!item) return false;
    if (item.message_type === "template") {
      if (restoredTemplate && !explicit) return false;
      if (restoredTemplate && !window.confirm("Replace the previously recovered template?")) return false;
      setRestoredTemplate(item);
      templateRetryRef.current = null;
      return true;
    }
    if (item.attachment) {
      if ((file || text.trim()) && !explicit) return false;
      if ((file || text.trim()) && !window.confirm("Replace the current draft with the recovered attachment?")) return false;
      const recovered = restoredFile(item.attachment);
      setFile(recovered);
      setUploadedFile(item.attachment);
      setUploadProgress(null);
      setText(item.caption || "");
      attempt.current = null;
      return true;
    }
    if (item.message_type !== "text") return false;
    if (file && !explicit) return false;
    if (file && !window.confirm("Replace the current attachment with the recovered text?")) return false;
    if (file) {
      setFile(null);
      setUploadedFile(null);
      setUploadProgress(null);
    }
    setText(previous => [item.text || "", previous].filter(Boolean).join("\n"));
    attempt.current = null;
    return true;
  }
  function keepUndoDraft(item) {
    if (!item?.message_id) return;
    try {
      if (restoreUndoDraft(item)) return;
    } catch {
      // Preserve the server's recovery payload if the composer cannot accept it yet.
    }
    setRecoveredDrafts(previous => [...previous.filter(draft => draft.message_id !== item.message_id), item]);
  }
  function restoreRecovered(item) {
    try {
      if (restoreUndoDraft(item, true)) setRecoveredDrafts(previous => previous.filter(draft => draft.message_id !== item.message_id));
    } catch (error) {
      setPollError(error.message);
    }
  }
  function undoMessage(message) {
    if (!undoState.canUndoNow(message) || operation.current) return;
    return change(async () => {
      try {
        const result = await chats.undo(id, message.id);
        if (!mounted.current) return;
        undoState.finish(message.id);
        removeMessage(message.id);
        keepUndoDraft(result);
      } catch (error) {
        const outcome = undoFailure(error);
        if (outcome === 'gone') { undoState.finish(message.id); removeMessage(message.id); return; }
        if (outcome === 'expired' || outcome === 'forbidden') {
          undoState.hide(message.id);
          toast.error(outcome === 'expired' ? 'Already sent.' : 'Only the sender can undo this message.');
          return;
        }
        throw error;
      }
    });
  }
  function deleteForMe(message) {
    if (operation.current) return;
    confirm(DELETE_FOR_ME_CONFIRMATION, async () => {
      try { await chats.deleteMessageForMe(id, message.id); }
      catch (error) { if (Number(error?.status) !== 404) throw error; }
      if (!mounted.current) return;
      undoState.finish(message.id);
      removeMessage(message.id);
    }, "Message deleted for you.");
  }
  function loadMessageRevisions(message, signal) {
    const latest = current.current.messages.find(item => item.id === message.id);
    if (!mounted.current || !current.current.detail || !messageActionPermissions(latest, composerCapabilities(current.current.detail), userId, true, true).revisions)
      return Promise.reject(new Error("Message revision history is unavailable."));
    return chats.messageRevisions(id, message.id, signal);
  }
  async function mutateMessage(message, actionName, text) {
    let failure;
    let saved = false;
    if (operation.current) return false;
    await change(async () => {
      try {
        const latest = current.current.messages.find(item => item.id === message.id);
        const currentGates = composerCapabilities(current.current.detail);
        if (!messageActionPermissions(latest, currentGates, userId, true, true)[actionName])
          throw new Error("This message action is no longer available.");
        const result = actionName === "edit"
          ? await chats.editMessage(id, message.id, text)
          : await chats.deleteMessageForEveryone(id, message.id);
        if (!mounted.current) return;
        if (result?.id !== message.id) throw new Error("The server did not confirm the message update.");
        updateUndoMessage(result);
        if (result.deleted_at) undoState.finish(message.id);
        saved = true;
        toast.success(actionName === 'edit' ? 'Message edited.' : 'Message deleted for everyone.');
      } catch (error) {
        if (Number(error?.status) === 401) throw error;
        failure = error;
      }
    });
    if (failure) { const message = revisionError(failure); if (mounted.current) toast.error(message); throw new Error(message); }
    return saved;
  }
  function chooseFile(next) {
    if (!next) return;
    const problem = fileProblem(next, composerCapabilities(current.current.detail));
    if (problem) { setPollError(problem); return; }
    attempt.current = null;
    setUploadedFile(null);
    setUploadProgress(null);
    setFile(next);
    setPollError("");
  }
  const send = async (event) => {
    event.preventDefault();
    if (!hasHumanControl() || !canSubmit || operation.current) return;
    stopTyping();
    const value = text.trim();
    if (!attempt.current || attempt.current.file !== file || attempt.current.text !== value)
      attempt.current = newStaffAttempt(file, value);
    await change(async () => {
      const saved = attempt.current;
      try {
        await sendStaffDraft({
          attempt: saved,
          latest: () => composerCapabilities(current.current.detail),
          alive: () => mounted.current && current.current.detail?.id === id,
          upload: async (next, kind, voice) => {
            const controller = new AbortController();
            uploadController.current = controller;
            setUploadProgress(0);
            try {
              return await chats.upload(id, next, kind, controller.signal, { voice, onUploadProgress: event => {
                if (mounted.current && event.total) setUploadProgress(Math.round(event.loaded / event.total * 100));
              } });
            } finally { if (uploadController.current === controller) uploadController.current = null; }
          },
          send: payload => chats.send(id, payload),
          onUploaded: setUploadedFile,
          onMessage: message => { undoState.register(message, composerCapabilities(current.current.detail).undoSeconds); updatePage({ items: [message] }); scrollPlan.current.bottom = true; },
          onFileSent: next => { attempt.current = next; setFile(null); setUploadedFile(null); setUploadProgress(null); },
        });
      } catch (error) {
        const friendly = staffMediaError(error, composerCapabilities(current.current.detail));
        if (friendly) error.staffMessage = friendly;
        if (error?.code === "CONVERSATION_409_IDEMPOTENCY") {
          if (attempt.current) { attempt.current.id = uid(); attempt.current.payload = null; }
        }
        throw error;
      }
      if (!mounted.current) return;
      attempt.current = null;
      setText("");
      setFile(null);
      setUploadedFile(null);
      setUploadProgress(null);
    }, "Message accepted for delivery.");
  };

  const sendTemplate = (payload, resetKey, endpointId) => {
    if (
      !latestCanSend("template") ||
      current.current.detail?.endpoint_id !== endpointId
    )
      return Promise.resolve(false);
    return change(async () => {
      if (
        !latestCanSend("template") ||
        current.current.detail?.endpoint_id !== endpointId
      )
        throw new Error("Template sending is currently unavailable.");
      let result;
      try {
        result = await chats.send(id, payload);
      } catch (error) {
        if (error?.code === "CONVERSATION_409_IDEMPOTENCY") resetKey();
        throw error;
      }
      if (!mounted.current) return;
      if (!result?.message?.id)
        throw new Error(
          "Message confirmation was not returned. Retry the same template.",
        );
      undoState.register(result.message, composerCapabilities(current.current.detail).undoSeconds);
      updatePage({ items: [result.message] });
      scrollPlan.current.bottom = true;
    }, "Template accepted for delivery.");
  };

  const retryMessage = (messageId) => {
    const original = current.current.messages.find(item => item.id === messageId);
    if (original?.deleted_at || original?.role !== "agent" || !["failed", "unknown"].includes(original.delivery_state)) return;
    if (original.delivery_state === "unknown" && !window.confirm("This message may already have arrived. Resending could deliver it twice. Continue?")) return;
    const messageType = () =>
      current.current.messages.find((item) => item.id === messageId)
        ?.message_type;
    if (!latestCanSend(messageType())) return;
    return change(async () => {
      if (!latestCanSend(messageType()))
        throw new Error("This message type is currently unavailable.");
      const key = resend.current.get(messageId) || uid();
      resend.current.set(messageId, key);
      let result;
      try {
        result = await chats.resend(id, messageId, key);
      } catch (failure) {
        if (failure?.code === "CONVERSATION_409_IDEMPOTENCY")
          resend.current.delete(messageId);
        throw failure;
      }
      if (!mounted.current) return;
      if (!result?.message?.id)
        throw new Error("Retry confirmation was not returned.");
      undoState.register(result.message, composerCapabilities(current.current.detail).undoSeconds);
      updatePage({ items: [result.message] });
      resend.current.delete(messageId);
    }, "Retry accepted.");
  };

  const loadOlder = () =>
    a.run(async () => {
      if (current.current.messages[0]?.seq == null) return;
      operation.current = true;
      version.current += 1;
      setOlderLoading(true);
      try {
        const page = await chats.messages(id, {
          before_seq: current.current.messages[0].seq,
          limit: 50,
        });
        updatePage(page, true, true);
      } finally {
        operation.current = false;
        setOlderLoading(false);
      }
    });
  const exportPdf = () => {
    setMenuOpen(false);
    a.run(async () => {
      const blob = await chats.exportPdf(id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `conversation-${id}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "PDF download started.");
  };

  return (
    <section className="pib-thread" aria-label="Conversation">
      <header className="pib-thread-header">
        <div className="pib-thread-top">
          <IconButton
            title="Back to conversations"
            icon={ArrowLeft}
            onClick={onBack}
          />
          {detail && <Avatar name={nameOf(detail.customer)} />}
          <div className="pib-thread-title">
            <h2>{detail ? nameOf(detail.customer) : "Conversation"}</h2>
            <span>
              <ChannelIcon channel={detail?.channel}/> {channelName(detail?.channel)}
            </span>
          </div>
          {detail && (
            <div className="pib-header-actions">
              <IconButton
                title="Customer details"
                icon={User}
                aria-expanded={detailsOpen}
                onClick={() => {
                  setDetailsOpen((value) => !value);
                  setMenuOpen(false);
                }}
              />
              <IconButton
                title="Refresh conversation"
                icon={RefreshCw}
                disabled={a.busy}
                onClick={manualRefresh}
              />
              <div className="pib-menu-anchor">
                <IconButton
                  title="Conversation actions"
                  icon={MoreHorizontal}
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((value) => !value)}
                />
                {menuOpen && (
                  <div className="pib-menu">
                    <button type="button" disabled={a.busy} onClick={exportPdf}>
                      <Download size={16} /> Export PDF
                    </button>
                    <button
                      type="button"
                      disabled={a.busy}
                      onClick={() =>
                        confirm(
                          active
                            ? "Close this conversation?"
                            : "Reopen this conversation?",
                          () => (active ? chats.close(id) : chats.reopen(id)),
                          active
                            ? "Conversation closed."
                            : "Conversation reopened.",
                        )
                      }
                    >
                      {active ? "Close conversation" : "Reopen conversation"}
                    </button>
                    {detail.status === "closed" && (
                      <button
                        type="button"
                        className="pib-danger"
                        disabled={a.busy}
                        onClick={() => {
                          setMenuOpen(false);
                          a.ask(
                            "Permanently delete this closed conversation?",
                            async () => {
                              await chats.remove(id);
                              onDeleted();
                            },
                            "Conversation deleted.",
                          );
                        }}
                      >
                        Delete conversation
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
        {detail && (
          <div className="pib-control-bar">
            <Status mode={detail.control_mode} status={detail.status} />
            <div className="pib-control-actions">
              {active && (
                <select
                  aria-label="Assign conversation"
                  value={detail.assigned_user_id || ""}
                  disabled={a.busy}
                  onChange={(event) => {
                    const value = event.target.value || null;
                    confirm(
                      "Change assigned superadmin?",
                      () => chats.assign(id, value),
                      "Assignment updated.",
                    );
                  }}
                >
                  <option value="">Unassigned</option>
                  {detail.assigned_user_id &&
                    !assignees.some(
                      (user) =>
                        user.user_id === detail.assigned_user_id &&
                        user.assignable !== false,
                    ) && (
                      <option value={detail.assigned_user_id} disabled>
                        Assigned admin
                      </option>
                    )}
                  {assignees
                    .filter((user) => user.assignable !== false)
                    .map((user) => (
                      <option key={user.user_id} value={user.user_id}>
                        {adminName(user)}
                      </option>
                    ))}
                </select>
              )}
              {canAccept && (
                <button
                  type="button"
                  className="pib-primary"
                  disabled={a.busy}
                  onClick={() =>
                    confirm(
                      "Accept human support request?",
                      () => changeControl("accept"),
                      "Handover accepted.",
                    )
                  }
                >
                  Accept handover
                </button>
              )}
              {canTakeover && (
                <button
                  type="button"
                  className={canAccept ? "pib-secondary" : "pib-primary"}
                  disabled={a.busy}
                  onClick={() =>
                    confirm(
                      "Take control of this conversation?",
                      () => changeControl("takeover"),
                      "Conversation taken over.",
                    )
                  }
                >
                  Take over
                </button>
              )}
              {human && (
                <button
                  type="button"
                  className="pib-primary"
                  disabled={a.busy}
                  onClick={() =>
                    confirm(
                      "Return this conversation to AI?",
                      () => changeControl("return-to-ai"),
                      "Returned to AI.",
                    )
                  }
                >
                  Return to AI
                </button>
              )}
            </div>
          </div>
        )}
      </header>
      <div className="pib-thread-body">
        <div className="pib-chat-column">
          <ErrorLine error={pollError || a.error} />
          {readDenied && <p role="status" className="pib-empty-text">Read receipts are unavailable for your access.</p>}
          <div
            className="pib-message-scroll"
            ref={scrollRef}
            onScroll={markVisibleRead}
            role="log"
            aria-label="Messages"
          >
            {loading && <p className="pib-empty-text">Loading conversation…</p>}
            {!loading && !detail && (
              <button
                type="button"
                className="pib-secondary"
                disabled={a.busy}
                onClick={manualRefresh}
              >
                Retry conversation
              </button>
            )}
            {more && (
              <div className="pib-older">
                <button
                  type="button"
                  className="pib-secondary"
                  disabled={a.busy || olderLoading}
                  onClick={loadOlder}
                >
                  <ChevronUp size={15} />
                  {olderLoading ? "Loading…" : "Load older messages"}
                </button>
              </div>
            )}
            {!loading && detail && !messages.length && (
              <p className="pib-empty-text">No messages yet.</p>
            )}
            {messages.map((item, index) => (
              <div key={item.id} className="pib-message-group">
                {dayOf(item.created_at) &&
                  (index === 0 ||
                    dayOf(item.created_at) !==
                      dayOf(messages[index - 1].created_at)) && (
                    <div className="pib-day">{dayOf(item.created_at)}</div>
                  )}
                {events
                  .filter(
                    (event) =>
                      event.at_seq <= item.seq &&
                      (index === 0 || event.at_seq > messages[index - 1].seq),
                  )
                  .map((event) => (
                    <div className="pib-event" key={eventKey(event)}>
                      {label(event.type)}
                      {event.actor_name ? ` · ${event.actor_name}` : ""}
                    </div>
                  ))}
                <MessageBubble
                  item={item}
                  gates={gates}
                  busy={a.busy}
                  downloadMedia={downloadMedia}
                  refreshMediaMessage={refreshMediaMessage}
                  onResend={retryMessage}
                  undoSeconds={undoState.countdown(item)}
                  onUndo={undoMessage}
                  onDelete={deleteForMe}
                  userId={userId}
                  onMutate={mutateMessage}
                  onRevisions={loadMessageRevisions}
                />
              </div>
            ))}
            {events
              .filter((event) => event.at_seq > (messages.at(-1)?.seq || 0))
              .map((event) => (
                <div key={eventKey(event)} className="pib-event">
                  {label(event.type)}
                </div>
              ))}
          </div>
          {detail?.channel === "webchat" && detail.status === "active" && visitorTyping && <p className="pib-visitor-typing" role="status">Visitor is typing…</p>}
          {detail && (
            <footer className="pib-composer">
              {controlNotice && human && (
                <div className="pib-composer-notice" role="status">
                  <span>{controlNotice}</span>
                </div>
              )}
              {!human && (
                <div className="pib-composer-notice">
                  <Bot size={17} />
                  <span>
                    {detail.status === "closed"
                      ? "This conversation is closed. Reopen it to continue."
                      : canAccept
                        ? "A visitor is waiting for human support. Accept handover or take over to reply."
                        : detail.control_mode === "ai_paused"
                          ? "AI is paused. Take over to send a reply."
                          : "AI is handling this conversation. Take over to reply."}
                  </span>
                </div>
              )}
              {human && composerNotice(gates) && (
                <div className="pib-composer-notice" role="status">
                  {composerNotice(gates)}
                </div>
              )}
              <RestoredDrafts items={recoveredDrafts} busy={a.busy} onRestore={restoreRecovered} onDiscard={messageId => setRecoveredDrafts(previous => previous.filter(item => item.message_id !== messageId))} />
              {gates.templates && (
                <TemplateComposer
                  key={detail.endpoint_id}
                  endpointId={detail.endpoint_id}
                  load={loadTemplates}
                  onSend={sendTemplate}
                  busy={a.busy}
                  forceOpen={!gates.text}
                  retryRef={templateRetryRef}
          restoredTemplate={restoredTemplate}
          onRestoredTemplate={clearRestoredTemplate}
                  onTypingChange={changeTyping}
                  onStopTyping={stopTyping}
                />
              )}
              <VoiceRecorder gates={gates} disabled={a.busy || Boolean(file)} onFile={chooseFile} />
              <form onSubmit={send}>
                {file && (
                  <div className="pib-file-preview">
                    <ChatSelectedFile
                      file={file}
                      uploaded={uploadedFile}
                      progress={uploadProgress}
                      disabled={a.busy}
                      busy={a.busy}
                      onRemove={() => { setFile(null); setUploadedFile(null); setUploadProgress(null); attempt.current = null; }}
                    />
                  </div>
                )}
                <div className="pib-compose-row">
                  <input
                    type="file"
                    ref={fileRef}
                    hidden
                    disabled={!canAttach || a.busy}
                    accept={acceptFiles(gates)}
            onChange={(event) => {
              const next = event.target.files?.[0];
              event.target.value = "";
              chooseFile(next);
            }}
                  />
                  {canAttach && (
                    <IconButton
                      title="Attach media"
                      icon={Paperclip}
                      disabled={a.busy}
                      onClick={() => fileRef.current?.click()}
                    />
                  )}
                  <textarea
                    rows={2}
                    aria-label="Reply"
                    placeholder={
                      canEditDraft
                        ? file
                          ? (rules.caption ? "Add a caption (optional)…" : "Send text separately…")
                          : "Type a reply…"
                        : "Manual replies unavailable"
                    }
                    value={text}
                    disabled={(!canEditDraft && !text) || a.busy}
                    onChange={(event) => handleText(event.target.value)}
                    onBlur={stopTyping}
                  />
                  <button
                    type="submit"
                    aria-label="Send reply"
                    className="pib-primary pib-send"
                    disabled={
                      !canSubmit || a.busy
                    }
                  >
                    <Send size={17} />
                    <span>Send</span>
                  </button>
                </div>
              </form>
              {canEditDraft && rules.max != null && <div className={"bb-staff-count" + (draftError ? " is-over" : "")}>{textSize(text, rules.unit)} / {rules.max} {rules.unit}</div>}
              {draftError && <ErrorLine error={draftError} />}
            </footer>
          )}
        </div>
        {detailsOpen && detail && (
          <CustomerPanel
            detail={detail}
            assignees={assignees}
            onClose={() => setDetailsOpen(false)}
          />
        )}
      </div>
      {a.dialog}
    </section>
  );
}

export function AdminPlatformInboxPage() {
  const toast = useAdminToast();
  const { user } = useAuth();
  const [platformWorkspaceId, setPlatformWorkspaceId] = useState("");
  useEffect(() => {
    let live = true;
    getPlatformWorkspace().then(data => {
      if (live) setPlatformWorkspaceId(data?.workspace?.id || data?.id || "");
    }).catch(() => {});
    return () => { live = false; };
  }, [user?.id]);
  const typing = useConversationTyping({ workspaceId: platformWorkspaceId, userId: user?.id });
  const [params, setParams] = useSearchParams();
  const selected = params.get("conversation_id") || "";
  const endpoint = params.get("endpoint_id") || "";
  const [assignees, setAssignees] = useState([]);
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [error, setError] = useState("");
  const [assigneeError, setAssigneeError] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [pageDepth, setPageDepth] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const eventCursor = useRef(0);
  const filterKey = JSON.stringify([filters, query, endpoint]);
  const request = useRef({ filterKey: "", depth: 1 });
  const activeFilters = Object.values(filters).filter(Boolean).length;

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    let live = true;
    chats
      .assignees()
      .then((response) => {
        if (live) {
          setAssignees(rows(response));
          setAssigneeError("");
        }
      })
      .catch((failure) => {
        if (live) {
          const reason = errorText(failure);
          setAssigneeError(reason);
          toast.error(reason);
        }
      });
    return () => {
      live = false;
    };
  }, [toast, refresh]);
  useEffect(() => {
    const [currentFilters, currentQuery, currentEndpoint] =
      JSON.parse(filterKey);
    if (request.current.filterKey !== filterKey) {
      request.current = { filterKey, depth: 1 };
      setItems([]);
      setCursor(null);
      setPageDepth(1);
      setLoading(true);
    }
    const depth =
      request.current.filterKey === filterKey
        ? Math.min(pageDepth, request.current.depth)
        : 1;
    const controller = new AbortController();
    let live = true;
    let timer;
    let delay = 4000;
    const poll = async () => {
      try {
        if (!document.hidden) {
          let next = null;
          const all = [];
          for (let index = 0; index < depth; index += 1) {
            const data = await chats.list(
              {
                ...currentFilters,
                endpoint_id: currentEndpoint,
                search: currentQuery,
                limit: 25,
                cursor: next,
              },
              controller.signal,
            );
            if (!live) return;
            all.push(...rows(data));
            next = data.next_cursor;
            eventCursor.current = Math.max(
              eventCursor.current,
              data.event_cursor || 0,
            );
            if (!next) break;
          }
          if (live) {
            setItems([...new Map(all.map((item) => [item.id, item])).values()]);
            setCursor(next);
            setError("");
          }
        }
        delay = 4000;
      } catch (failure) {
        if (live && !controller.signal.aborted) {
          setError(errorText(failure));
          delay = Math.min(delay * 2, 30000);
        }
      } finally {
        if (live) {
          setLoading(false);
          setLoadingMore(false);
          timer = setTimeout(poll, delay);
        }
      }
    };
    poll();
    return () => {
      live = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [filterKey, pageDepth, refresh]);
  const select = (id) =>
    setParams((old) => {
      const next = new URLSearchParams(old);
      if (id) next.set("conversation_id", id);
      else next.delete("conversation_id");
      return next;
    });
  const refreshList = () => setRefresh((value) => value + 1);
  const changeFilter = (key, value) =>
    setFilters((old) => ({ ...old, [key]: value }));
  const loadMore = () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    request.current.depth = pageDepth + 1;
    setPageDepth((value) => value + 1);
  };

  return (
    <main className="pib-page">
      <header className="pib-page-heading">
        <div>
          <span className="pib-eyebrow">
            <Globe size={15} /> PLATFORM · ALL CHANNELS
          </span>
          <h1>Support Inbox</h1>
          <p>Manage platform conversations across every connected channel.</p>
        </div>
        <button
          type="button"
          aria-label="Refresh inbox"
          className="pib-secondary"
          onClick={refreshList}
        >
          <RefreshCw size={17} /> Refresh inbox
        </button>
      </header>
      <div className={`pib-workspace${selected ? " pib-has-selection" : ""}`}>
        <aside className="pib-list" aria-label="Conversations">
          <div className="pib-list-heading">
            <h2>Conversations</h2>
            <IconButton
              title="Filters"
              icon={SlidersHorizontal}
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((value) => !value)}
            >
              {activeFilters > 0 && (
                <span className="pib-filter-count">{activeFilters}</span>
              )}
            </IconButton>
          </div>
          <div className="pib-list-controls">
            <div className="pib-search">
              <Search size={18} />
              <input
                aria-label="Search conversations"
                value={search}
                maxLength={100}
                placeholder="Search conversations"
                onChange={(event) => setSearch(event.target.value)}
              />
              {search && (
                <IconButton
                  title="Clear search"
                  icon={X}
                  onClick={() => setSearch("")}
                />
              )}
            </div>
            <div className="pib-tabs" aria-label="Unread filter">
              <button
                type="button"
                aria-pressed={filters.unread === ""}
                onClick={() => changeFilter("unread", "")}
              >
                All chats
              </button>
              <button
                type="button"
                aria-pressed={filters.unread === "true"}
                onClick={() => changeFilter("unread", "true")}
              >
                Unread
              </button>
              <button
                type="button"
                className="pib-filter-toggle"
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((value) => !value)}
              >
                Filters <ChevronDown size={14} />
              </button>
            </div>
            <div className="pib-channel-tabs" aria-label="Channel filter">
              {["", "whatsapp", "messenger", "instagram", "webchat"].map(value => <button key={value} type="button" aria-pressed={filters.channel === value} onClick={() => changeFilter("channel", value)}>{value && <ChannelIcon channel={value}/>} {value ? channelName(value) : "All channels"}</button>)}
            </div>
            {filtersOpen && (
              <div className="pib-filter-panel">
                <label>
                  Status
                  <select
                    value={filters.status}
                    onChange={(event) =>
                      changeFilter("status", event.target.value)
                    }
                  >
                    <option value="">All statuses</option>
                    {["active", "closed"].map((value) => (
                      <option key={value} value={value}>
                        {label(value)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Control mode
                  <select
                    value={filters.control_mode}
                    onChange={(event) =>
                      changeFilter("control_mode", event.target.value)
                    }
                  >
                    <option value="">All modes</option>
                    {[
                      "ai_active",
                      "human_active",
                      "ai_paused",
                      "awaiting_human",
                    ].map((value) => (
                      <option key={value} value={value}>
                        {label(value)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Assigned to
                  <select
                    value={filters.assigned}
                    onChange={(event) =>
                      changeFilter("assigned", event.target.value)
                    }
                  >
                    <option value="">All admins</option>
                    <option value="me">Me</option>
                    <option value="none">Unassigned</option>
                    {assignees
                      .filter((user) => user.assignable !== false)
                      .map((user) => (
                        <option key={user.user_id} value={user.user_id}>
                          {adminName(user)}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Read status
                  <select
                    value={filters.unread}
                    onChange={(event) =>
                      changeFilter("unread", event.target.value)
                    }
                  >
                    <option value="">All</option>
                    <option value="true">Unread</option>
                    <option value="false">Read</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="pib-secondary"
                  onClick={() => setFilters(EMPTY_FILTERS)}
                >
                  Reset filters
                </button>
              </div>
            )}
            {endpoint && (
              <span className="pib-endpoint-filter">
                Endpoint filter active
              </span>
            )}
            <ErrorLine error={error || assigneeError} />
          </div>
          <div className="pib-list-scroll">
            {loading && <p className="pib-empty-text">Loading inbox…</p>}
            {!loading && !items.length && !error && (
              <div className="pib-empty-list">
                <MessageCircle size={30} />
                <strong>No conversations found</strong>
                <span>Try a different search or filter.</span>
              </div>
            )}
            {items.map((item) => {
              const preview = inboxPreview(item, user?.id);
              return (
              <button
                key={item.id}
                type="button"
                className={`pib-list-item${selected === item.id ? " pib-selected" : ""}`}
                aria-current={selected === item.id ? "true" : undefined}
                onClick={() => select(item.id)}
              >
                <Avatar small name={nameOf(item.customer)} />
                <div className="pib-list-copy">
                  <div className="pib-list-name">
                    <strong>{nameOf(item.customer)}</strong>
                    {preview.createdAt && <time dateTime={preview.createdAt}>{inboxPreviewTime(preview.createdAt)}</time>}
                  </div>
                  <div className="pib-list-sub">
                    <span>
                      {item.channel === "webchat" && item.status === "active" && typing.entries[item.id] ? "Visitor is typing…" : preview.text}
                    </span>
                    {item.unread_count > 0 && (
                      <b className="pib-unread">{item.unread_count}</b>
                    )}
                  </div>
                  {item.customer?.phone_masked && <div className="pib-channel-label">{item.customer.phone_masked}</div>}
                  <div className="pib-channel-label"><ChannelIcon channel={item.channel}/> {channelName(item.channel)}</div>
                  <Status mode={item.control_mode} status={item.status} />
                </div>
              </button>
              );
            })}
            {cursor && (
              <div className="pib-list-more">
                <button
                  type="button"
                  className="pib-secondary"
                  disabled={loadingMore}
                  onClick={loadMore}
                >
                  {loadingMore ? "Loading…" : "Load more conversations"}
                </button>
              </div>
            )}
          </div>
        </aside>
        {selected ? (
          <Thread
            key={JSON.stringify([user?.id, selected])}
            id={selected}
            userId={user?.id}
            assignees={assignees}
            visitorTyping={typing.entries[selected] === true}
            onVisitorTypingPoll={typing.fromPoll}
            onChanged={refreshList}
            onDeleted={() => {
              select("");
              refreshList();
            }}
            onBack={() => select("")}
          />
        ) : (
          <section className="pib-no-thread">
            <span>
              <MessageCircle size={38} />
            </span>
            <h2>Select a conversation</h2>
            <p>
              Open a website conversation to view messages and customer details.
            </p>
          </section>
        )}
      </div>
    </main>
  );
}