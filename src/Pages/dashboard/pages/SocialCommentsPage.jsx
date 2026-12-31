import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  Ban,
  ExternalLink,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  EmptyState,
  FieldInput,
  FieldSelect,
  FieldTextarea,
  FormField,
  Modal,
  PageHeader,
  Panel,
  Tabs,
} from "../../../components/dashboard/common/DashboardUI";
import { useOptionalDashboardToast } from "../../../components/dashboard/common/DashboardToastProvider";
import SocialPostComposer from "../../../components/dashboard/social/SocialPostComposer";
import SocialConnectWizard from "../../../components/dashboard/social/SocialConnectWizard";
import { useAuth } from "../../../context/AuthContext";
import { useWorkspace } from "../../../context/WorkspaceContext";
import {
  clearPendingSocialReply,
  readPendingSocialReply,
  savePendingSocialReply,
  saveSocialOnboardingContext,
  socialCommentsApi,
} from "../../../services/dashboard/social-comments.api";
import "./SocialCommentsPage.css";

const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const REPLY_POLL_MS = 2500;
const REPLY_POLL_MAX_MS = 10 * 60 * 1000;
const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DELAY_PRESETS = [
  { value: 0, label: "Immediate (0s)" },
  { value: 15, label: "15 seconds" },
  { value: 30, label: "30 seconds" },
  { value: 60, label: "1 minute (60s)" },
  { value: 300, label: "5 minutes (300s)" },
  { value: 900, label: "15 minutes (900s)" },
  { value: 1800, label: "30 minutes (1800s)" },
  { value: 3600, label: "1 hour (3600s)" },
];

const CAPABILITY_LABELS = {
  account_access: "Account access",
  read_posts: "Read posts",
  read_comments: "Read comments",
  sync_replies: "Sync replies",
  public_reply: "Public replies",
  private_reply: "Private replies",
  webhooks: "Live comment updates",
  change_events: "Edit/delete updates",
  ai_suggestions: "AI suggestions",
  automatic_replies: "Automatic replies",
  moderate_comments: "Hide/unhide comments",
  publish_post: "Create & publish posts",
};

function formatDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getHealthInfo(connection) {
  const state = connection?.health?.state || "temporary_problem";
  const lastVerified = formatDate(connection?.health?.last_verified_at);
  const missing = Object.values(connection?.capabilities || {})
    .flatMap((c) => (Array.isArray(c?.missing_permissions) ? c.missing_permissions : []))
    .filter((v, i, arr) => arr.indexOf(v) === i);

  switch (state) {
    case "healthy":
      return { badge: "Connected", tone: "is-healthy", text: "", button: "" };
    case "limited":
      return {
        badge: "Connected, with limits",
        tone: "is-warning",
        text: "Connected, with limits.",
        button: "Log in again",
      };
    case "temporary_problem":
      return {
        badge: "Checking later",
        tone: "is-warning",
        text: "We could not check this account just now. We try again by ourselves.",
        button: "",
      };
    case "stale":
      return {
        badge: "Status outdated",
        tone: "is-muted",
        text: lastVerified ? `Last checked on ${lastVerified}.` : "Last check date unavailable.",
        button: "",
      };
    case "unverified":
      return {
        badge: "Checking permissions",
        tone: "is-muted",
        text: "We are checking the permissions.",
        button: "",
        disableReplies: true,
      };
    case "permission_missing":
      return {
        badge: "Permission missing",
        tone: "is-error",
        text: missing.length
          ? `A permission is missing: ${missing.join(", ")}. Comments are paused.`
          : "A permission is missing. Comments are paused.",
        button: "Log in again",
      };
    case "reauthorization_required":
      return {
        badge: "Login expired",
        tone: "is-error",
        text: "The login has expired or was removed. Comments are paused.",
        button: "Log in again",
      };
    case "asset_access_lost":
      return {
        badge: "Access lost",
        tone: "is-error",
        text: `This login no longer has access to ${connection?.name || "this account"}.`,
        button: "Log in again",
      };
    default:
      return {
        badge: "Checking later",
        tone: "is-warning",
        text: "We could not check this account just now. We try again by ourselves.",
        button: "",
      };
  }
}

function getCap(connection, key) {
  return (
    connection?.capabilities?.[key] || {
      available: false,
      reason: "permissions_unverified",
      missing_permissions: [],
    }
  );
}

function isHiddenCap(cap) {
  return [
    "not_supported",
    "not_enabled",
    "automatic_replies_disabled",
    "ai_not_configured",
  ].includes(cap?.reason);
}

function isReauthSoon(connection) {
  if (!connection?.reauthorize_before) return false;
  const ts = new Date(connection.reauthorize_before).getTime();
  return !Number.isNaN(ts) && ts - Date.now() <= TWO_WEEKS_MS;
}

function isWithinSevenDays(commentedAt) {
  if (!commentedAt) return true;
  const ts = new Date(commentedAt).getTime();
  if (Number.isNaN(ts)) return true;
  return Date.now() - ts <= SEVEN_DAYS_MS;
}

function metaErrorMessage(error) {
  const reason = error?.data?.reason;
  if (["rate_limited", "temporary_problem", "credential_unconfirmed"].includes(reason)) {
    return "Try again later.";
  }
  return "Meta did not accept this reply.";
}

function defaultSettingsForm() {
  return {
    mode: "suggest",
    delay_seconds: 900,
    jitter_seconds: 0,
    private_reply_enabled: false,
    apply_to_pending: false,
    working_hours_enabled: false,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    start: "09:00",
    end: "18:00",
    days: ["mon", "tue", "wed", "thu", "fri"],
  };
}

function settingsToForm(data) {
  const base = defaultSettingsForm();
  if (!data) return base;
  const wh = data.working_hours;
  const delaySec = Number.isFinite(Number(data.delay_seconds))
    ? Number(data.delay_seconds)
    : Number.isFinite(Number(data.delay_minutes))
      ? Number(data.delay_minutes) * 60
      : 900;
  return {
    mode: data.mode || "suggest",
    delay_seconds: delaySec,
    jitter_seconds: Number.isFinite(Number(data.jitter_seconds))
      ? Number(data.jitter_seconds)
      : 0,
    private_reply_enabled: Boolean(data.private_reply_enabled),
    apply_to_pending: false,
    working_hours_enabled: Boolean(wh),
    timezone: wh?.timezone || base.timezone,
    start: wh?.start || "09:00",
    end: wh?.end || "18:00",
    days: Array.isArray(wh?.days) && wh.days.length ? wh.days : base.days,
  };
}

function formToSettingsPayload(form) {
  return {
    mode: form.mode,
    delay_seconds: Math.max(0, Math.min(86400, Number(form.delay_seconds) || 0)),
    jitter_seconds: Math.max(0, Math.min(300, Number(form.jitter_seconds) || 0)),
    private_reply_enabled: Boolean(form.private_reply_enabled),
    apply_to_pending: Boolean(form.apply_to_pending),
    working_hours: form.working_hours_enabled
      ? {
          timezone: form.timezone.trim() || "UTC",
          start: form.start,
          end: form.end,
          days: form.days,
        }
      : null,
  };
}

function PostMediaThumb({ url }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <span className="sc-post-thumb" aria-hidden="true">
        <ImageIcon size={20} />
      </span>
    );
  }
  return (
    <span className="sc-post-thumb">
      <img src={url} alt="" onError={() => setFailed(true)} />
    </span>
  );
}

function CommentItem({
  comment,
  post,
  connection,
  canReply,
  dismissedSuggestionIds,
  onDismissSuggestionId,
  onCommentPatched,
  onReloadComments,
  onReloadConnections,
  onRemoveComment,
  onGoToAccounts,
}) {
  const toast = useOptionalDashboardToast();
  const [replyKind, setReplyKind] = useState("public");
  const [draft, setDraft] = useState("");
  const [suggestions, setSuggestions] = useState(
    Array.isArray(comment.suggestions) ? comment.suggestions : [],
  );
  const [loadingSuggest, setLoadingSuggest] = useState(false);
  const [suggestError, setSuggestError] = useState("");
  const [sending, setSending] = useState(false);
  const [moderating, setModerating] = useState(false);
  const [replyError, setReplyError] = useState("");
  const [unconfirmedInfo, setUnconfirmedInfo] = useState(null);
  const pollTimerRef = useRef(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimeout(pollTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (Array.isArray(comment.suggestions)) {
      setSuggestions(comment.suggestions);
    }
  }, [comment.suggestions]);

  const health = getHealthInfo(connection);
  const pubCap = getCap(connection, "public_reply");
  const privCap = getCap(connection, "private_reply");
  const aiCap = getCap(connection, "ai_suggestions");
  const modCap = getCap(connection, "moderate_comments");

  const activeLastReply =
    replyKind === "private" ? comment.last_private_reply : comment.last_reply;
  const privateEligibleByAge = isWithinSevenDays(comment.commented_at);
  const privateAlreadySent =
    replyKind === "private" && comment.last_private_reply?.status === "sent";

  const canUsePublic =
    canReply && !health.disableReplies && pubCap.available === true;
  const canUsePrivate =
    canReply &&
    !health.disableReplies &&
    privCap.available === true &&
    !isHiddenCap(privCap);
  const canModerate =
    canReply && !health.disableReplies && modCap.available === true && !isHiddenCap(modCap);

  const isCurrentlySending = sending || activeLastReply?.status === "sending";
  const isSuggestionDismissed =
    Boolean(comment.suggestion_id) &&
    dismissedSuggestionIds?.has(comment.suggestion_id);

  const handleReplyError = useCallback(
    (err, kind, body, key, startedAt, retryFn) => {
      const code = err?.code;
      if (code === "SOCIAL_409_REPLY_IN_PROGRESS") {
        if (Date.now() - startedAt < REPLY_POLL_MAX_MS) {
          pollTimerRef.current = setTimeout(() => {
            if (mountedRef.current) retryFn();
          }, REPLY_POLL_MS);
          return;
        }
        clearPendingSocialReply(comment.id, kind);
        setSending(false);
        setReplyError("Sending timed out. Please refresh comments to check status.");
        return;
      }

      if (code === "NETWORK_ERROR" || code === "REQUEST_TIMEOUT") {
        setSending(false);
        setReplyError("Connection interrupted. Press Send again to retry safely.");
        return;
      }

      clearPendingSocialReply(comment.id, kind);
      setSending(false);

      if (code === "SOCIAL_409_ALREADY_REPLIED") {
        setReplyError(
          kind === "private"
            ? "A private reply was already sent for this comment."
            : "Somebody replied meanwhile. Your reply was not sent.",
        );
        onReloadComments();
        return;
      }

      if (
        code === "SOCIAL_502_REPLY_UNCONFIRMED" ||
        code === "SOCIAL_409_UNCONFIRMED_REPLY"
      ) {
        setUnconfirmedInfo({
          kind,
          text: body.text || "",
          previousReplyId:
            err?.data?.reply_id || activeLastReply?.id || body.previous_reply_id || null,
        });
        onReloadComments();
        return;
      }

      if (code === "SOCIAL_409_CAPABILITY_UNAVAILABLE") {
        setReplyError("This account cannot send this reply right now.");
        onReloadConnections();
        return;
      }

      if (code === "SOCIAL_422_COMMENT_DELETED") {
        onRemoveComment(comment.id);
        toast?.info("Comment removed", "This comment was deleted.");
        return;
      }

      if (code === "SOCIAL_503_CONNECTION_REAUTH_REQUIRED") {
        setReplyError("The account must be connected again. Nothing was posted.");
        onReloadConnections();
        return;
      }

      if (code === "SOCIAL_502_META_API_ERROR") {
        setReplyError(metaErrorMessage(err));
        return;
      }

      if (code === "IDEMPOTENCY_KEY_CONFLICT") return;

      if (code === "VALIDATION_422") {
        setReplyError(
          kind === "private" && !privateEligibleByAge
            ? "Private replies are only allowed within 7 days of the comment."
            : "Please check your reply text (1 to 2000 characters).",
        );
        return;
      }

      setReplyError("Not sent. Please try again.");
    },
    [
      comment.id,
      activeLastReply?.id,
      privateEligibleByAge,
      onReloadComments,
      onReloadConnections,
      onRemoveComment,
      toast,
    ],
  );

  const executeReply = useCallback(
    async (kind, body, key, startedAt = Date.now()) => {
      clearTimeout(pollTimerRef.current);
      setSending(true);
      setReplyError("");
      savePendingSocialReply(comment.id, kind, { key, body, startedAt });

      try {
        await socialCommentsApi.sendReply(comment.id, body, key);
        clearPendingSocialReply(comment.id, kind);
        if (!mountedRef.current) return;
        setSending(false);
        setDraft("");
        setUnconfirmedInfo(null);
        toast?.success("Reply sent", "Your reply was posted.");
        onReloadComments();
      } catch (err) {
        if (!mountedRef.current) return;
        handleReplyError(err, kind, body, key, startedAt, () =>
          executeReply(kind, body, key, startedAt),
        );
      }
    },
    [comment.id, handleReplyError, onReloadComments, toast],
  );

  useEffect(() => {
    const pending = readPendingSocialReply(comment.id, replyKind);
    if (pending?.key && pending?.body && !sending) {
      setDraft(pending.body.text || "");
      executeReply(replyKind, pending.body, pending.key, pending.startedAt || Date.now());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comment.id, replyKind]);

  async function handleSuggest() {
    if (loadingSuggest) return;
    setLoadingSuggest(true);
    setSuggestError("");
    try {
      const res = await socialCommentsApi.suggestReplies(comment.id);
      setSuggestions(Array.isArray(res?.variants) ? res.variants : []);
    } catch (err) {
      const code = err?.code;
      if (code === "RATE_LIMIT_429") setSuggestError("The AI limit for today is reached.");
      else if (code === "SOCIAL_422_COMMENT_DELETED") onRemoveComment(comment.id);
      else if (
        code === "SOCIAL_409_CAPABILITY_UNAVAILABLE" ||
        code === "SOCIAL_503_CONNECTION_REAUTH_REQUIRED"
      ) {
        onReloadConnections();
        setSuggestError("Please check the connected account status.");
      } else setSuggestError("Not available just now.");
    } finally {
      setLoadingSuggest(false);
    }
  }

  async function handleAcceptStoredSuggestion(variantIndex, variantText) {
    if (!comment.suggestion_id || isCurrentlySending) return;
    const key = crypto.randomUUID();
    const prevId = activeLastReply?.id || null;
    const body = {
      variant_index: variantIndex,
      text: null,
      private_reply: replyKind === "private",
      previous_reply_id: prevId,
      unconfirmed_checked: false,
    };
    setSending(true);
    setReplyError("");
    const startedAt = Date.now();
    const run = async () => {
      try {
        await socialCommentsApi.acceptSuggestion(comment.suggestion_id, body, key);
        if (!mountedRef.current) return;
        setSending(false);
        toast?.success("Reply sent", "Suggested reply was posted.");
        onReloadComments();
      } catch (err) {
        if (!mountedRef.current) return;
        handleReplyError(
          err,
          replyKind,
          { ...body, text: variantText },
          key,
          startedAt,
          run,
        );
      }
    };
    run();
  }

  async function handleRejectStoredSuggestion() {
    if (!comment.suggestion_id) return;
    try {
      await socialCommentsApi.rejectSuggestion(comment.suggestion_id);
      onDismissSuggestionId?.(comment.suggestion_id);
      toast?.info("Suggestion dismissed", "Hidden from this comment.");
    } catch {
      toast?.error("Could not dismiss suggestion", "Please try again.");
    }
  }

  async function handleToggleHide() {
    if (!canModerate || moderating) return;
    setModerating(true);
    try {
      const res = comment.is_hidden
        ? await socialCommentsApi.unhideComment(comment.id)
        : await socialCommentsApi.hideComment(comment.id);
      onCommentPatched?.(comment.id, {
        is_hidden: res?.is_hidden ?? !comment.is_hidden,
        status: res?.status ?? comment.status,
      });
      toast?.success(
        comment.is_hidden ? "Comment unhidden" : "Comment hidden",
        comment.is_hidden
          ? "The comment is visible again."
          : "The comment was hidden.",
      );
    } catch (err) {
      if (
        err?.code === "SOCIAL_409_CAPABILITY_UNAVAILABLE" ||
        err?.code === "SOCIAL_503_CONNECTION_REAUTH_REQUIRED"
      ) {
        onReloadConnections();
      }
      toast?.error("Action failed", "Nothing changed. Please check account permissions.");
    } finally {
      setModerating(false);
    }
  }

  async function handleIgnore() {
    if (!canReply || moderating) return;
    setModerating(true);
    try {
      const res = await socialCommentsApi.ignoreComment(comment.id);
      onCommentPatched?.(comment.id, { status: res?.status || "ignored" });
      toast?.info("Comment ignored", "Marked as ignored in Bellbee.");
    } catch {
      toast?.error("Could not ignore comment", "Please try again.");
    } finally {
      setModerating(false);
    }
  }

  function handleSendSubmit(e) {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || trimmed.length > 2000 || isCurrentlySending) return;

    const pending = readPendingSocialReply(comment.id, replyKind);
    const prevId = activeLastReply?.id || undefined;
    const nextBody = {
      text: trimmed,
      private_reply: replyKind === "private",
      ...(prevId ? { previous_reply_id: prevId } : {}),
    };

    const samePending =
      pending?.key &&
      pending?.body?.text === nextBody.text &&
      Boolean(pending?.body?.private_reply) === nextBody.private_reply &&
      (pending?.body?.previous_reply_id || null) === (nextBody.previous_reply_id || null);

    const key = samePending ? pending.key : crypto.randomUUID();
    executeReply(replyKind, nextBody, key);
  }

  function handleSendAfterUnconfirmedCheck() {
    const text = (unconfirmedInfo?.text || draft || "").trim();
    const prevId =
      unconfirmedInfo?.previousReplyId || activeLastReply?.id || undefined;
    if (!text || !prevId) return;
    const key = crypto.randomUUID();
    const body = {
      text,
      private_reply: (unconfirmedInfo?.kind || replyKind) === "private",
      previous_reply_id: prevId,
      unconfirmed_checked: true,
    };
    setUnconfirmedInfo(null);
    executeReply(unconfirmedInfo?.kind || replyKind, body, key);
  }

  const showUnconfirmedBanner =
    Boolean(unconfirmedInfo) ||
    comment.last_reply?.status === "unconfirmed" ||
    comment.last_private_reply?.status === "unconfirmed";

  return (
    <article className={`sc-comment-card ${comment.is_hidden ? "is-hidden" : ""}`}>
      <div className="sc-comment-head">
        <div>
          <span className="sc-comment-author">
            {comment.author_name || "Unknown user"}
          </span>
          {comment.platform && (
            <span style={{ marginLeft: 6, fontSize: 10.5, color: "var(--db-muted)" }}>
              · {comment.platform}
            </span>
          )}
          {comment.commented_at && (
            <span style={{ marginLeft: 8, fontSize: 11, color: "var(--db-muted)" }}>
              {formatDate(comment.commented_at)}
            </span>
          )}
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          {comment.status && (
            <span
              className={`sc-pill ${
                comment.status === "replied"
                  ? "is-healthy"
                  : comment.status === "needs_you"
                    ? "is-warning"
                    : "is-muted"
              }`}
            >
              {comment.status}
            </span>
          )}
          {comment.classification && (
            <span className="sc-pill">{comment.classification}</span>
          )}
          {comment.is_hidden && <span className="sc-pill is-muted">Hidden</span>}

          {canModerate && (
            <button
              type="button"
              className="spc-mini-btn"
              disabled={moderating}
              onClick={handleToggleHide}
              title={comment.is_hidden ? "Unhide comment" : "Hide comment"}
            >
              {comment.is_hidden ? <Eye size={12} /> : <EyeOff size={12} />}{" "}
              {comment.is_hidden ? "Unhide" : "Hide"}
            </button>
          )}
          {canReply && comment.status !== "ignored" && (
            <button
              type="button"
              className="spc-mini-btn"
              disabled={moderating}
              onClick={handleIgnore}
              title="Ignore in Bellbee"
            >
              <Ban size={12} /> Ignore
            </button>
          )}
        </div>
      </div>

      {/* Render strictly as plain text, never HTML */}
      <p className="sc-comment-text">{comment.text || ""}</p>

      {comment.last_reply && (
        <div
          className={`sc-reply-summary ${
            comment.last_reply.status === "unconfirmed" ? "is-unconfirmed" : ""
          }`}
        >
          <strong>
            Public reply ({comment.last_reply.status})
            {comment.last_reply.automatic ? " · AI automatic" : ""}
          </strong>
          {comment.last_reply.text ? (
            <p style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>
              {comment.last_reply.text}
            </p>
          ) : null}
        </div>
      )}

      {comment.last_private_reply && (
        <div
          className={`sc-reply-summary ${
            comment.last_private_reply.status === "unconfirmed" ? "is-unconfirmed" : ""
          }`}
        >
          <strong>
            <Lock size={11} style={{ display: "inline", marginRight: 4 }} />
            Private reply ({comment.last_private_reply.status})
          </strong>
          {comment.last_private_reply.text ? (
            <p style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>
              {comment.last_private_reply.text}
            </p>
          ) : null}
        </div>
      )}

      {showUnconfirmedBanner && (
        <div className="sc-health-note is-warning" role="alert">
          <p style={{ margin: "0 0 8px" }}>
            Facebook or Instagram did not confirm this reply. Check the post before you
            send it again.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {post?.permalink && (
              <a
                href={post.permalink}
                target="_blank"
                rel="noopener noreferrer"
                className="dp-secondary-button"
              >
                <ExternalLink size={13} />
                Open post
              </a>
            )}
            <button
              type="button"
              className="dp-secondary-button"
              onClick={onReloadComments}
            >
              <RefreshCw size={13} />
              Refresh
            </button>
            {canReply && (
              <button
                type="button"
                className="dp-primary-button"
                disabled={isCurrentlySending || !(unconfirmedInfo?.text || draft.trim())}
                onClick={handleSendAfterUnconfirmedCheck}
              >
                It is not there, send again
              </button>
            )}
          </div>
        </div>
      )}

      {canReply && (
        <>
          {!isSuggestionDismissed && suggestions.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div className="sc-suggestions">
                {suggestions.map((variant, idx) => (
                  <div key={idx} style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                    <button
                      type="button"
                      className="sc-suggestion-chip"
                      onClick={() => setDraft(variant)}
                      title="Click to edit in reply box"
                    >
                      {variant}
                    </button>
                    {comment.suggestion_id && (
                      <button
                        type="button"
                        className="spc-mini-btn"
                        disabled={isCurrentlySending}
                        onClick={() => handleAcceptStoredSuggestion(idx, variant)}
                        title="Send this suggestion immediately"
                      >
                        Send
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {comment.suggestion_id && (
                <div>
                  <button
                    type="button"
                    className="dp-text-button"
                    onClick={handleRejectStoredSuggestion}
                  >
                    Dismiss suggestions
                  </button>
                </div>
              )}
            </div>
          )}

          {suggestError && (
            <div className="sc-health-note is-warning">
              {suggestError}{" "}
              {suggestError === "Not available just now." && (
                <button
                  type="button"
                  className="dp-text-button"
                  onClick={handleSuggest}
                >
                  Try again
                </button>
              )}
            </div>
          )}

          {replyError && (
            <div className="sc-health-note is-error" role="alert">
              {replyError}{" "}
              {replyError.includes("connected again") && (
                <button
                  type="button"
                  className="dp-text-button"
                  onClick={onGoToAccounts}
                >
                  Go to Accounts
                </button>
              )}
            </div>
          )}

          <form className="sc-reply-form" onSubmit={handleSendSubmit}>
            <FieldTextarea
              rows={2}
              maxLength={2000}
              placeholder={
                isCurrentlySending
                  ? "Sending…"
                  : replyKind === "private"
                    ? "Write a private message reply…"
                    : "Write a public comment reply…"
              }
              value={draft}
              disabled={isCurrentlySending || (replyKind === "private" && privateAlreadySent)}
              onChange={(e) => setDraft(e.target.value)}
            />

            <div className="sc-reply-controls">
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                {!isHiddenCap(aiCap) && (
                  <button
                    type="button"
                    className="dp-secondary-button"
                    disabled={loadingSuggest || !aiCap.available || health.disableReplies}
                    onClick={handleSuggest}
                  >
                    <Sparkles size={13} />
                    {aiCap.reason === "permissions_unverified"
                      ? "Checking…"
                      : loadingSuggest
                        ? "Suggesting…"
                        : "Suggest a reply"}
                  </button>
                )}

                {!isHiddenCap(privCap) && (
                  <label className="sc-reply-toggle">
                    <input
                      type="checkbox"
                      checked={replyKind === "private"}
                      disabled={!canUsePrivate || !privateEligibleByAge || privateAlreadySent}
                      onChange={(e) =>
                        setReplyKind(e.target.checked ? "private" : "public")
                      }
                    />
                    Reply privately
                    {privCap.reason === "permission_missing" && " (Log in again)"}
                    {!privateEligibleByAge && " (7-day limit passed)"}
                  </label>
                )}
              </div>

              <button
                type="submit"
                className="dp-primary-button"
                disabled={
                  isCurrentlySending ||
                  !draft.trim() ||
                  (replyKind === "public"
                    ? !canUsePublic
                    : !canUsePrivate || !privateEligibleByAge || privateAlreadySent)
                }
              >
                <Send size={13} />
                {isCurrentlySending
                  ? "Sending…"
                  : replyKind === "public" && pubCap.reason === "permissions_unverified"
                    ? "Checking…"
                    : "Send"}
              </button>
            </div>
          </form>
        </>
      )}
    </article>
  );
}

export default function SocialCommentsPage() {
  const location = useLocation();
  const toast = useOptionalDashboardToast();
  const { user } = useAuth();
  const { subscribeSocket, recoveryRevision } = useWorkspace();

  const workspaceId = user?.current_workspace_id || "";
  const workspaceRole = String(user?.workspace_role || user?.role || "").toLowerCase();
  const isWorkspaceOwner = workspaceRole === "owner";
  const perms = user?.current_workspace?.access_manifest?.permissions || [];
  const canRead = perms.includes("social:read");
  const canReply = perms.includes("social:reply");
  const canManage = perms.includes("social:manage");
  const canPublish = perms.includes("social:publish");

  const [tab, setTab] = useState("Accounts");
  const [availability, setAvailability] = useState("loading");
  const [publishingHidden, setPublishingHidden] = useState(false);
  const [wizardHidden, setWizardHidden] = useState(false);
  const [connections, setConnections] = useState([]);
  const [connectionsError, setConnectionsError] = useState("");
  const [connectingPlatform, setConnectingPlatform] = useState("");
  const [syncingId, setSyncingId] = useState("");

  // Disconnect modal
  const [disconnectTarget, setDisconnectTarget] = useState(null);
  const [purgeOnDisconnect, setPurgeOnDisconnect] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  // Comments View Mode: "posts" (By Post) vs "inbox" (All Comments)
  const [commentsView, setCommentsView] = useState("posts");
  const [selectedConnectionFilter, setSelectedConnectionFilter] = useState("");
  const [postChannelFilter, setPostChannelFilter] = useState("");
  const [postSortBy, setPostSortBy] = useState("newest");
  const [commentStatusFilter, setCommentStatusFilter] = useState("");
  const [commentSortBy, setCommentSortBy] = useState("newest");
  const [posts, setPosts] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [selectedPost, setSelectedPost] = useState(null);
  const [comments, setComments] = useState([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [inboxComments, setInboxComments] = useState([]);
  const [inboxCursor, setInboxCursor] = useState(null);
  const [loadingInbox, setLoadingInbox] = useState(false);
  const [dismissedSuggestions, setDismissedSuggestions] = useState(() => new Set());
  const [publicationRefreshTick, setPublicationRefreshTick] = useState(0);

  // Post-level settings modal
  const [postSettingsTarget, setPostSettingsTarget] = useState(null);
  const [postSettingsForm, setPostSettingsForm] = useState(defaultSettingsForm);
  const [savingPostSettings, setSavingPostSettings] = useState(false);

  // Workspace / Account settings tab
  const [settingsConnectionId, setSettingsConnectionId] = useState("");
  const [settingsScope, setSettingsScope] = useState("workspace");
  const [settingsForm, setSettingsForm] = useState(defaultSettingsForm);
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [autoModeDisabled, setAutoModeDisabled] = useState(false);

  const connectionById = useMemo(() => {
    const map = new Map();
    connections.forEach((c) => map.set(c.id, c));
    return map;
  }, [connections]);

  const loadConnections = useCallback(async (signal) => {
    setConnectionsError("");
    try {
      const data = await socialCommentsApi.listConnections(signal);
      if (signal?.aborted) return;
      const list = Array.isArray(data)
        ? data
        : Array.isArray(data?.data)
          ? data.data
          : [];
      setConnections(list);
      setAvailability("available");
    } catch (err) {
      if (signal?.aborted || err.code === "REQUEST_CANCELLED") return;
      const reason = err?.data?.reason;
      if (
        err?.code === "SOCIAL_503_UNAVAILABLE" &&
        ["social_disabled", "workspace_not_eligible"].includes(reason)
      ) {
        setAvailability("hidden");
        return;
      }
      setAvailability("available");
      setConnectionsError("Unable to load connected accounts right now.");
    }
  }, []);

  useEffect(() => {
    if (!canRead) return undefined;
    const controller = new AbortController();
    loadConnections(controller.signal);
    return () => controller.abort();
  }, [canRead, loadConnections, recoveryRevision]);

  useEffect(() => {
    if (location.state?.socialConnected) {
      toast?.success("Account connected", "Your social account is connected and syncing.");
    }
  }, [location.state?.socialConnected, toast]);

  const loadPosts = useCallback(
    async ({ append = false, cursor = null } = {}, signal) => {
      setLoadingPosts(true);
      if (!append) setNextCursor(null);
      try {
        const res = await socialCommentsApi.listPosts(
          {
            connection_id: selectedConnectionFilter || undefined,
            channel: postChannelFilter || undefined,
            sort_by: postSortBy || "newest",
            cursor: append ? cursor : undefined,
          },
          signal,
        );
        if (signal?.aborted) return;
        const list = Array.isArray(res?.data) ? res.data : [];
        setPosts((old) => (append ? [...old, ...list] : list));
        setNextCursor(res?.next_cursor || null);
      } catch (err) {
        if (!signal?.aborted && err.code !== "REQUEST_CANCELLED") {
          toast?.error("Could not load posts", "Please try again.");
        }
      } finally {
        if (!signal?.aborted) setLoadingPosts(false);
      }
    },
    [selectedConnectionFilter, postChannelFilter, postSortBy, toast],
  );

  const loadComments = useCallback(
    async (postId, signal) => {
      if (!postId) return;
      setLoadingComments(true);
      try {
        const res = await socialCommentsApi.listPostComments(
          postId,
          {
            status: commentStatusFilter || undefined,
            sort_by: commentSortBy || "newest",
          },
          signal,
        );
        if (signal?.aborted) return;
        setComments(Array.isArray(res?.data) ? res.data : []);
      } catch (err) {
        if (!signal?.aborted && err.code !== "REQUEST_CANCELLED") {
          toast?.error("Could not load comments", "Please try again.");
        }
      } finally {
        if (!signal?.aborted) setLoadingComments(false);
      }
    },
    [commentStatusFilter, commentSortBy, toast],
  );

  const loadInboxComments = useCallback(
    async ({ append = false, cursor = null } = {}, signal) => {
      setLoadingInbox(true);
      if (!append) setInboxCursor(null);
      try {
        const res = await socialCommentsApi.listAllComments(
          {
            status: commentStatusFilter || undefined,
            channel: postChannelFilter || undefined,
            connection_id: selectedConnectionFilter || undefined,
            sort_by: commentSortBy || "newest",
            limit: 50,
            cursor: append ? cursor : undefined,
          },
          signal,
        );
        if (signal?.aborted) return;
        const list = Array.isArray(res?.data) ? res.data : [];
        setInboxComments((old) => (append ? [...old, ...list] : list));
        setInboxCursor(res?.next_cursor || null);
      } catch (err) {
        if (!signal?.aborted && err.code !== "REQUEST_CANCELLED") {
          toast?.error("Could not load comments inbox", "Please try again.");
        }
      } finally {
        if (!signal?.aborted) setLoadingInbox(false);
      }
    },
    [
      commentStatusFilter,
      postChannelFilter,
      selectedConnectionFilter,
      commentSortBy,
      toast,
    ],
  );

  useEffect(() => {
    if (availability !== "available" || tab !== "Posts & Comments") return undefined;
    const controller = new AbortController();
    if (commentsView === "posts") loadPosts({ append: false }, controller.signal);
    else loadInboxComments({ append: false }, controller.signal);
    return () => controller.abort();
  }, [availability, tab, commentsView, loadPosts, loadInboxComments, recoveryRevision]);

  useEffect(() => {
    if (!selectedPost?.id || commentsView !== "posts") {
      setComments([]);
      return undefined;
    }
    const controller = new AbortController();
    loadComments(selectedPost.id, controller.signal);
    return () => controller.abort();
  }, [selectedPost?.id, commentsView, loadComments, recoveryRevision]);

  const loadSettings = useCallback(
    async (connId, signal) => {
      setLoadingSettings(true);
      try {
        const res = await socialCommentsApi.getSettings(connId || undefined, signal);
        if (signal?.aborted) return;
        setSettingsScope(res?.scope || (connId ? "connection" : "workspace"));
        setSettingsForm(settingsToForm(res));
      } catch (err) {
        if (!signal?.aborted && err.code !== "REQUEST_CANCELLED") {
          toast?.error("Could not load settings", "Please try again.");
        }
      } finally {
        if (!signal?.aborted) setLoadingSettings(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    if (availability !== "available" || tab !== "Reply Settings") return undefined;
    const controller = new AbortController();
    loadSettings(settingsConnectionId, controller.signal);
    return () => controller.abort();
  }, [availability, tab, settingsConnectionId, loadSettings]);

  // Live WebSocket updates (Section 11)
  useEffect(() => {
    if (availability !== "available" || !subscribeSocket) return undefined;
    return subscribeSocket((channel, event) => {
      if (channel !== "social" || !event) return;
      if (event.workspace_id && workspaceId && event.workspace_id !== workspaceId) {
        return;
      }
      switch (event.type) {
        case "social.connection.status_changed":
          loadConnections();
          break;
        case "social.sync.completed":
          loadConnections();
          if (tab === "Posts & Comments") {
            if (commentsView === "posts") loadPosts({ append: false });
            else loadInboxComments({ append: false });
          }
          break;
        case "social.comment.created":
          if (commentsView === "inbox") loadInboxComments({ append: false });
          else if (selectedPost?.id && event.post_id === selectedPost.id) {
            loadComments(selectedPost.id);
          } else if (tab === "Posts & Comments") {
            loadPosts({ append: false });
          }
          break;
        case "social.comment.updated":
          if (event.comment_id) {
            const patch = (list) =>
              list.map((c) =>
                c.id === event.comment_id
                  ? {
                      ...c,
                      status: event.status ?? c.status,
                      is_hidden:
                        typeof event.is_hidden === "boolean"
                          ? event.is_hidden
                          : c.is_hidden,
                    }
                  : c,
              );
            setComments(patch);
            setInboxComments(patch);
          }
          break;
        case "social.suggestions.ready":
          if (event.comment_id) {
            const patch = (list) =>
              list.map((c) =>
                c.id === event.comment_id
                  ? {
                      ...c,
                      suggestions: Array.isArray(event.variants)
                        ? event.variants
                        : c.suggestions,
                      classification: event.classification ?? c.classification,
                      status: event.status ?? c.status,
                    }
                  : c,
              );
            setComments(patch);
            setInboxComments(patch);
          }
          break;
        case "social.reply.sent":
        case "social.reply.failed":
        case "social.reply.scheduled":
        case "social.reply.cancelled":
          if (commentsView === "inbox") loadInboxComments({ append: false });
          else if (selectedPost?.id) loadComments(selectedPost.id);
          break;
        case "social.publication.updated":
          setPublicationRefreshTick((n) => n + 1);
          break;
        default:
          break;
      }
    });
  }, [
    availability,
    subscribeSocket,
    workspaceId,
    tab,
    commentsView,
    selectedPost?.id,
    loadConnections,
    loadPosts,
    loadComments,
    loadInboxComments,
  ]);

  async function handleStartConnect(platform, connectionId = "") {
    if (!canManage || connectingPlatform) return;
    setConnectingPlatform(connectionId || platform);
    try {
      const res = await socialCommentsApi.startConnect({
        platform,
        connection_id: connectionId || undefined,
      });
      if (!res?.oauth_url) throw new Error("Missing login URL.");
      saveSocialOnboardingContext({ workspaceId, platform, connectionId });
      window.location.assign(res.oauth_url);
    } catch (err) {
      if (
        err?.code === "SOCIAL_503_UNAVAILABLE" &&
        err?.data?.reason === "login_not_configured"
      ) {
        toast?.error("Unavailable", "Connecting is not available yet.");
      } else {
        toast?.error("Could not start login", "Please try again.");
      }
      setConnectingPlatform("");
    }
  }

  async function handleSync(connectionId) {
    if (!canManage || syncingId) return;
    setSyncingId(connectionId);
    try {
      await socialCommentsApi.syncConnection(connectionId);
      toast?.info("Sync started", "Posts and comments are importing in the background.");
      loadConnections();
    } catch (err) {
      if (err?.code === "RATE_LIMIT_429" || err?.status === 429) {
        toast?.info("Please wait", "You can sync an account once per minute.");
      } else {
        toast?.error("Sync failed", "Unable to sync this account right now.");
      }
    } finally {
      setSyncingId("");
    }
  }

  async function handleConfirmDisconnect() {
    if (!disconnectTarget || disconnecting) return;
    setDisconnecting(true);
    try {
      await socialCommentsApi.disconnectConnection(disconnectTarget.id, {
        purge: purgeOnDisconnect,
      });
      toast?.success(
        "Account disconnected",
        `${disconnectTarget.name || "Account"} was disconnected.`,
      );
      setDisconnectTarget(null);
      setPurgeOnDisconnect(false);
      loadConnections();
      if (selectedPost?.connection_id === disconnectTarget.id) {
        setSelectedPost(null);
        setComments([]);
      }
    } catch {
      toast?.error("Disconnect failed", "Please try again.");
    } finally {
      setDisconnecting(false);
    }
  }

  async function handleQuickPostModeChange(post, nextMode) {
    if (!canManage || !post?.id) return;
    try {
      await socialCommentsApi.patchPostReplyMode(post.id, {
        mode: nextMode === "__default__" ? null : nextMode,
        apply_to_pending: false,
      });
      toast?.success("Post mode updated", "Reply mode for this post was saved.");
      loadPosts({ append: false });
      setSelectedPost((old) =>
        old?.id === post.id
          ? {
              ...old,
              effective_reply_mode:
                nextMode === "__default__" ? old.effective_reply_mode : nextMode,
            }
          : old,
      );
    } catch (err) {
      if (
        err?.code === "SOCIAL_503_UNAVAILABLE" &&
        err?.data?.reason === "automatic_replies_disabled"
      ) {
        setAutoModeDisabled(true);
        toast?.info("Automatic mode unavailable", "Automatic replies are disabled.");
      } else {
        toast?.error("Could not update mode", "Please try again.");
      }
    }
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    if (!canManage || savingSettings) return;
    setSavingSettings(true);
    try {
      await socialCommentsApi.saveSettings(
        formToSettingsPayload(settingsForm),
        settingsConnectionId || undefined,
      );
      toast?.success("Settings saved", "Reply settings were updated.");
    } catch (err) {
      if (
        err?.code === "SOCIAL_503_UNAVAILABLE" &&
        err?.data?.reason === "automatic_replies_disabled"
      ) {
        setAutoModeDisabled(true);
        setSettingsForm((old) => ({ ...old, mode: "suggest" }));
        toast?.info("Automatic mode unavailable", "Automatic replies are disabled.");
      } else if (err?.code === "SOCIAL_409_CAPABILITY_UNAVAILABLE") {
        toast?.error("Permission required", "This account lacks permission for this setting.");
        loadConnections();
      } else {
        toast?.error("Could not save settings", "Please check your values and try again.");
      }
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSavePostSettings(e) {
    e.preventDefault();
    if (!postSettingsTarget || !canManage || savingPostSettings) return;
    setSavingPostSettings(true);
    try {
      await socialCommentsApi.savePostSettings(
        postSettingsTarget.id,
        formToSettingsPayload(postSettingsForm),
      );
      toast?.success("Post settings saved", "Reply settings for this post were updated.");
      setPostSettingsTarget(null);
      loadPosts({ append: false });
    } catch (err) {
      if (
        err?.code === "SOCIAL_503_UNAVAILABLE" &&
        err?.data?.reason === "automatic_replies_disabled"
      ) {
        setAutoModeDisabled(true);
        setPostSettingsForm((old) => ({ ...old, mode: "suggest" }));
        toast?.info("Automatic mode unavailable", "Automatic replies are disabled.");
      } else if (err?.code === "SOCIAL_409_CAPABILITY_UNAVAILABLE") {
        toast?.error("Permission required", "This account cannot enable private replies.");
        loadConnections();
      } else {
        toast?.error("Could not save post settings", "Please try again.");
      }
    } finally {
      setSavingPostSettings(false);
    }
  }

  async function handleResetPostSettings() {
    if (!postSettingsTarget || !canManage || savingPostSettings) return;
    setSavingPostSettings(true);
    try {
      await socialCommentsApi.resetPostSettings(postSettingsTarget.id);
      toast?.success("Post settings reset", "This post now uses the account settings.");
      setPostSettingsTarget(null);
      loadPosts({ append: false });
    } catch {
      toast?.error("Reset failed", "Please try again.");
    } finally {
      setSavingPostSettings(false);
    }
  }

  if (availability === "hidden") {
    return (
      <Panel>
        <EmptyState
          icon={MessageSquare}
          title="Social Comments is not enabled"
          description="Social Comments is not available for this workspace yet."
        />
      </Panel>
    );
  }

  const activeSettingsConnection = settingsConnectionId
    ? connectionById.get(settingsConnectionId)
    : null;
  const allowAutoMode =
    !autoModeDisabled &&
    (!activeSettingsConnection ||
      getCap(activeSettingsConnection, "automatic_replies").available === true);
  const allowPrivateSetting =
    !activeSettingsConnection ||
    getCap(activeSettingsConnection, "private_reply").available === true;

  const availableTabs = [
    "Accounts",
    "Posts & Comments",
    ...(!publishingHidden && (canPublish || canRead) ? ["Create a Post"] : []),
    ...(canManage ? ["Reply Settings"] : []),
  ];

  const handleCommentPatched = (commentId, patch) => {
    const apply = (list) =>
      list.map((c) => (c.id === commentId ? { ...c, ...patch } : c));
    setComments(apply);
    setInboxComments(apply);
  };

  return (
    <div className="sc-page">
      <PageHeader
        eyebrow="SOCIAL MODULE"
        title="Facebook & Instagram Social"
        description="Connect accounts, manage comments with AI suggestions, and create or schedule posts."
      >
        {canManage && tab === "Accounts" && (
          <>
            <button
              type="button"
              className="dp-primary-button"
              disabled={Boolean(connectingPlatform)}
              onClick={() => handleStartConnect("facebook")}
            >
              {connectingPlatform === "facebook" ? "Opening Meta…" : "Connect Facebook"}
            </button>
            <button
              type="button"
              className="dp-secondary-button"
              disabled={Boolean(connectingPlatform)}
              onClick={() => handleStartConnect("instagram")}
            >
              {connectingPlatform === "instagram" ? "Opening Meta…" : "Connect Instagram"}
            </button>
          </>
        )}
      </PageHeader>

      <Tabs items={availableTabs} active={tab} onChange={setTab} />

      {availability === "loading" ? (
        <Panel>
          <p role="status">Loading Social module…</p>
        </Panel>
      ) : tab === "Accounts" ? (
        <>
          <Panel>
            {connectionsError && (
              <div className="sc-banner is-error" role="alert" style={{ marginBottom: 14 }}>
                <span>{connectionsError}</span>
                <button
                  type="button"
                  className="dp-secondary-button"
                  onClick={() => loadConnections()}
                >
                  Retry
                </button>
              </div>
            )}

            {connections.length === 0 ? (
              <EmptyState
                icon={MessageSquare}
                title="No social accounts connected"
                description={
                  canManage
                    ? "Connect a Facebook Page or Instagram professional account to manage comments and posts."
                    : "No Facebook or Instagram accounts are connected to this workspace yet."
                }
                buttonText={canManage ? "Connect Facebook" : undefined}
                onAction={canManage ? () => handleStartConnect("facebook") : undefined}
              />
            ) : (
              <div className="sc-accounts-grid">
                {connections.map((conn) => {
                  const health = getHealthInfo(conn);
                  const webhookCap = getCap(conn, "webhooks");
                  const offCaps = Object.entries(conn.capabilities || {}).filter(
                    ([, cap]) => cap?.available === false && !isHiddenCap(cap),
                  );
                  const reauthHint = isReauthSoon(conn);
                  const upgradeHint = conn.upgrade_recommended === true;

                  return (
                    <article className="sc-account-card" key={conn.id}>
                      <div className="sc-account-card-head">
                        <span className="sc-avatar">
                          {conn.picture_url ? (
                            <img src={conn.picture_url} alt="" />
                          ) : (
                            String(conn.name || conn.platform || "S")
                              .slice(0, 1)
                              .toUpperCase()
                          )}
                        </span>
                        <div className="sc-account-title">
                          <strong>{conn.name || conn.username || conn.external_id}</strong>
                          <span>
                            {conn.platform}
                            {conn.username ? ` · @${conn.username}` : ""}
                            {conn.last_synced_at
                              ? ` · Synced ${formatDate(conn.last_synced_at)}`
                              : ""}
                          </span>
                        </div>
                        <span className={`sc-pill ${health.tone}`}>{health.badge}</span>
                      </div>

                      {health.text && (
                        <p className={`sc-health-note ${health.tone}`}>{health.text}</p>
                      )}

                      {upgradeHint && (
                        <p className="sc-health-note is-warning">
                          A newer login that does not expire is available. Log in again
                          when convenient; this account keeps working until then.
                        </p>
                      )}

                      {conn.health?.state === "limited" && offCaps.length > 0 && (
                        <div className="sc-cap-list">
                          {offCaps.map(([key]) => (
                            <span key={key} className="sc-pill is-warning">
                              {CAPABILITY_LABELS[key] || key}: off
                            </span>
                          ))}
                        </div>
                      )}

                      {webhookCap.reason === "webhook_field_missing" && (
                        <p className="sc-health-note is-warning">
                          New comments arrive with a delay (up to about 20 minutes). Log
                          in again to repair live updates.
                        </p>
                      )}

                      {conn.sync_state === "pending" && (
                        <p className="sc-health-note">First import is in progress…</p>
                      )}
                      {conn.sync_state === "delayed" && (
                        <p className="sc-health-note is-warning">Comments may be missing.</p>
                      )}
                      {conn.sync_state === "paused" && (
                        <p className="sc-health-note is-error">Sync is paused.</p>
                      )}

                      {reauthHint && (
                        <p className="sc-health-note is-warning">
                          Login expires on {formatDate(conn.reauthorize_before)}. Log in
                          again soon to avoid interruption.
                        </p>
                      )}

                      {canManage && (
                        <div className="sc-account-actions">
                          {(health.button ||
                            reauthHint ||
                            upgradeHint ||
                            webhookCap.reason === "webhook_field_missing") && (
                            <button
                              type="button"
                              className="dp-primary-button"
                              disabled={Boolean(connectingPlatform)}
                              onClick={() => handleStartConnect(conn.platform, conn.id)}
                            >
                              {connectingPlatform === conn.id
                                ? "Opening Meta…"
                                : health.button || "Log in again"}
                            </button>
                          )}
                          <button
                            type="button"
                            className="dp-secondary-button"
                            disabled={syncingId === conn.id}
                            onClick={() => handleSync(conn.id)}
                          >
                            <RefreshCw size={13} />
                            {syncingId === conn.id ? "Syncing…" : "Sync now"}
                          </button>
                          <button
                            type="button"
                            className="dp-secondary-button"
                            onClick={() => {
                              setDisconnectTarget(conn);
                              setPurgeOnDisconnect(false);
                            }}
                          >
                            <Trash2 size={13} />
                            Disconnect
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </Panel>

          {!wizardHidden && canManage && (
            <SocialConnectWizard
              workspaceId={workspaceId}
              canManage={canManage}
              onUnavailable={() => setWizardHidden(true)}
            />
          )}
        </>
      ) : tab === "Posts & Comments" ? (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className={
                commentsView === "posts" ? "dp-primary-button" : "dp-secondary-button"
              }
              onClick={() => setCommentsView("posts")}
            >
              By Post
            </button>
            <button
              type="button"
              className={
                commentsView === "inbox" ? "dp-primary-button" : "dp-secondary-button"
              }
              onClick={() => setCommentsView("inbox")}
            >
              All Comments Inbox
            </button>
          </div>

          {commentsView === "inbox" ? (
            <Panel>
              <div className="sc-comments-header">
                <h2 style={{ margin: 0, fontSize: 16 }}>All Comments Inbox</h2>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <FieldSelect
                    aria-label="Filter by status"
                    value={commentStatusFilter}
                    onChange={(e) => {
                      setCommentStatusFilter(e.target.value);
                      setInboxCursor(null);
                    }}
                  >
                    <option value="">All statuses</option>
                    <option value="new">New</option>
                    <option value="needs_you">Needs you</option>
                    <option value="replied">Replied</option>
                    <option value="ignored">Ignored</option>
                  </FieldSelect>

                  <FieldSelect
                    aria-label="Filter by channel"
                    value={postChannelFilter}
                    onChange={(e) => {
                      setPostChannelFilter(e.target.value);
                      setInboxCursor(null);
                    }}
                  >
                    <option value="">All channels</option>
                    <option value="facebook">Facebook</option>
                    <option value="instagram">Instagram</option>
                  </FieldSelect>

                  <FieldSelect
                    aria-label="Sort comments"
                    value={commentSortBy}
                    onChange={(e) => {
                      setCommentSortBy(e.target.value);
                      setInboxCursor(null);
                    }}
                  >
                    <option value="newest">Newest first</option>
                    <option value="oldest">Oldest first</option>
                  </FieldSelect>

                  <button
                    type="button"
                    className="dp-secondary-button"
                    disabled={loadingInbox}
                    onClick={() => loadInboxComments({ append: false })}
                  >
                    <RefreshCw size={13} />
                    Refresh
                  </button>
                </div>
              </div>

              {loadingInbox && inboxComments.length === 0 ? (
                <p role="status">Loading comments…</p>
              ) : inboxComments.length === 0 ? (
                <EmptyState
                  icon={MessageSquare}
                  title="No comments found"
                  description="Try changing your filters or wait for new comments."
                />
              ) : (
                <div className="sc-comments-list">
                  {inboxComments.map((comment) => (
                    <CommentItem
                      key={comment.id}
                      comment={comment}
                      post={null}
                      connection={connectionById.get(comment.connection_id)}
                      canReply={canReply}
                      dismissedSuggestionIds={dismissedSuggestions}
                      onDismissSuggestionId={(sid) =>
                        setDismissedSuggestions((old) => new Set([...old, sid]))
                      }
                      onCommentPatched={handleCommentPatched}
                      onReloadComments={() => loadInboxComments({ append: false })}
                      onReloadConnections={() => loadConnections()}
                      onRemoveComment={(id) =>
                        setInboxComments((old) => old.filter((c) => c.id !== id))
                      }
                      onGoToAccounts={() => setTab("Accounts")}
                    />
                  ))}
                  {inboxCursor && (
                    <button
                      type="button"
                      className="dp-secondary-button"
                      disabled={loadingInbox}
                      onClick={() =>
                        loadInboxComments({ append: true, cursor: inboxCursor })
                      }
                    >
                      {loadingInbox ? "Loading…" : "Load more comments"}
                    </button>
                  )}
                </div>
              )}
            </Panel>
          ) : (
            <div className="sc-workspace">
              <Panel className="sc-posts-pane">
                <div className="sc-pane-header">
                  <div className="dp-panel-heading" style={{ marginBottom: 10 }}>
                    <h2>Posts</h2>
                  </div>
                  <div className="sc-filter-bar">
                    <FieldSelect
                      aria-label="Filter by channel"
                      value={postChannelFilter}
                      onChange={(e) => {
                        setPostChannelFilter(e.target.value);
                        setNextCursor(null);
                        setSelectedPost(null);
                      }}
                    >
                      <option value="">All channels</option>
                      <option value="facebook">Facebook</option>
                      <option value="instagram">Instagram</option>
                    </FieldSelect>

                    <FieldSelect
                      aria-label="Sort posts"
                      value={postSortBy}
                      onChange={(e) => {
                        setPostSortBy(e.target.value);
                        setNextCursor(null);
                      }}
                    >
                      <option value="newest">Newest</option>
                      <option value="oldest">Oldest</option>
                      <option value="most_comments">Most comments</option>
                    </FieldSelect>

                    {connections.length > 0 && (
                      <FieldSelect
                        aria-label="Filter by account"
                        value={selectedConnectionFilter}
                        onChange={(e) => {
                          setSelectedConnectionFilter(e.target.value);
                          setNextCursor(null);
                          setSelectedPost(null);
                        }}
                      >
                        <option value="">All accounts</option>
                        {connections.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name || c.username || c.platform}
                          </option>
                        ))}
                      </FieldSelect>
                    )}
                  </div>
                </div>

                <div className="sc-posts-scroll">
                  {loadingPosts && posts.length === 0 ? (
                    <p role="status">Loading posts…</p>
                  ) : posts.length === 0 ? (
                    <EmptyState
                      icon={MessageSquare}
                      title="No posts yet"
                      description="Posts will appear here after your connected account finishes syncing."
                    />
                  ) : (
                    <div className="sc-posts-list">
                      {posts.map((post) => (
                        <button
                          key={post.id}
                          type="button"
                          className={`sc-post-item ${
                            selectedPost?.id === post.id ? "is-active" : ""
                          }`}
                          onClick={() => setSelectedPost(post)}
                        >
                          <PostMediaThumb url={post.thumbnail_url || post.media_url} />
                          <div className="sc-post-body">
                            <p className="sc-post-caption">
                              {post.caption || "(No caption)"}
                            </p>
                            <div className="sc-post-meta">
                              <span>{post.comment_count ?? 0} comments</span>
                              {post.effective_reply_mode && (
                                <span>· mode: {post.effective_reply_mode}</span>
                              )}
                              {post.published_at && (
                                <span>· {formatDate(post.published_at)}</span>
                              )}
                            </div>
                          </div>
                        </button>
                      ))}

                      {nextCursor && (
                        <button
                          type="button"
                          className="dp-secondary-button"
                          disabled={loadingPosts}
                          onClick={() => loadPosts({ append: true, cursor: nextCursor })}
                        >
                          {loadingPosts ? "Loading…" : "Load more posts"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </Panel>

              <Panel className="sc-comments-pane">
                {!selectedPost ? (
                  <EmptyState
                    icon={MessageSquare}
                    title="Select a post"
                    description="Choose a post on the left to read its comments and reply."
                  />
                ) : (
                  <>
                    <div className="sc-comments-header">
                      <div style={{ minWidth: 0 }}>
                        <h2 style={{ margin: 0, fontSize: 16 }}>
                          {selectedPost.caption || "Post comments"}
                        </h2>
                        <p
                          style={{
                            margin: "4px 0 0",
                            fontSize: 11,
                            color: "var(--db-muted)",
                          }}
                        >
                          Mode: {selectedPost.effective_reply_mode || "default"}
                          {selectedPost.published_at
                            ? ` · Published ${formatDate(selectedPost.published_at)}`
                            : ""}
                        </p>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          gap: 8,
                          flexWrap: "wrap",
                          alignItems: "center",
                        }}
                      >
                        <FieldSelect
                          aria-label="Filter post comments by status"
                          value={commentStatusFilter}
                          onChange={(e) => setCommentStatusFilter(e.target.value)}
                        >
                          <option value="">All statuses</option>
                          <option value="new">New</option>
                          <option value="needs_you">Needs you</option>
                          <option value="replied">Replied</option>
                          <option value="ignored">Ignored</option>
                        </FieldSelect>

                        <FieldSelect
                          aria-label="Sort comments"
                          value={commentSortBy}
                          onChange={(e) => setCommentSortBy(e.target.value)}
                        >
                          <option value="newest">Newest first</option>
                          <option value="oldest">Oldest first</option>
                        </FieldSelect>

                        {canManage && (
                          <FieldSelect
                            aria-label="Quick post reply mode"
                            value={selectedPost.effective_reply_mode || "suggest"}
                            onChange={(e) =>
                              handleQuickPostModeChange(selectedPost, e.target.value)
                            }
                          >
                            <option value="suggest">Mode: Suggest</option>
                            <option value="off">Mode: Off</option>
                            {!autoModeDisabled && <option value="auto">Mode: Auto</option>}
                            <option value="__default__">Reset to account default</option>
                          </FieldSelect>
                        )}

                        {selectedPost.permalink && (
                          <a
                            href={selectedPost.permalink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="dp-secondary-button"
                          >
                            <ExternalLink size={13} />
                            View post
                          </a>
                        )}
                        {canManage && (
                          <button
                            type="button"
                            className="dp-secondary-button"
                            onClick={() => {
                              setPostSettingsTarget(selectedPost);
                              setPostSettingsForm({
                                ...defaultSettingsForm(),
                                mode: selectedPost.effective_reply_mode || "suggest",
                              });
                            }}
                          >
                            <Settings size={13} />
                            Post settings
                          </button>
                        )}
                        <button
                          type="button"
                          className="dp-secondary-button"
                          disabled={loadingComments}
                          onClick={() => loadComments(selectedPost.id)}
                        >
                          <RefreshCw size={13} />
                          Refresh
                        </button>
                      </div>
                    </div>

                    <div className="sc-comments-scroll">
                      {loadingComments && comments.length === 0 ? (
                        <p role="status">Loading comments…</p>
                      ) : comments.length === 0 ? (
                        <EmptyState
                          icon={MessageSquare}
                          title="No comments on this post"
                          description="New comments will show up here automatically."
                        />
                      ) : (
                        <div className="sc-comments-list">
                          {comments.map((comment) => (
                            <CommentItem
                              key={comment.id}
                              comment={comment}
                              post={selectedPost}
                              connection={connectionById.get(selectedPost.connection_id)}
                              canReply={canReply}
                              dismissedSuggestionIds={dismissedSuggestions}
                              onDismissSuggestionId={(sid) =>
                                setDismissedSuggestions((old) => new Set([...old, sid]))
                              }
                              onCommentPatched={handleCommentPatched}
                              onReloadComments={() => loadComments(selectedPost.id)}
                              onReloadConnections={() => loadConnections()}
                              onRemoveComment={(id) =>
                                setComments((old) => old.filter((c) => c.id !== id))
                              }
                              onGoToAccounts={() => setTab("Accounts")}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </Panel>
            </div>
          )}
        </>
      ) : tab === "Create a Post" ? (
        <SocialPostComposer
          connections={connections}
          canPublish={canPublish}
          isWorkspaceOwner={isWorkspaceOwner}
          publicationRefreshTick={publicationRefreshTick}
          onReloadConnections={() => loadConnections()}
          onDisabled={() => {
            setPublishingHidden(true);
            setTab("Accounts");
          }}
        />
      ) : (
        <Panel>
          <div className="dp-panel-heading">
            <div>
              <h2>Reply Settings</h2>
              <p className="dp-panel-description" style={{ marginBottom: 0 }}>
                Scope currently applied: <strong>{settingsScope}</strong>. A post setting
                wins over the account, which wins over the workspace.
              </p>
            </div>
            <FieldSelect
              aria-label="Settings scope"
              value={settingsConnectionId}
              onChange={(e) => setSettingsConnectionId(e.target.value)}
            >
              <option value="">Workspace default</option>
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  Account: {c.name || c.username || c.platform}
                </option>
              ))}
            </FieldSelect>
          </div>

          {loadingSettings ? (
            <p role="status">Loading settings…</p>
          ) : (
            <form
              onSubmit={handleSaveSettings}
              style={{ display: "flex", flexDirection: "column", gap: 16 }}
            >
              <div className="sc-settings-grid">
                <FormField label="Reply mode">
                  <FieldSelect
                    value={settingsForm.mode}
                    onChange={(e) =>
                      setSettingsForm((old) => ({ ...old, mode: e.target.value }))
                    }
                  >
                    <option value="suggest">Suggest (AI writes, a person sends)</option>
                    <option value="off">Off (AI does nothing by itself)</option>
                    {allowAutoMode && <option value="auto">Automatic</option>}
                  </FieldSelect>
                </FormField>

                <FormField label="Delay (seconds, 0–86400)">
                  <FieldSelect
                    value={settingsForm.delay_seconds}
                    onChange={(e) =>
                      setSettingsForm((old) => ({
                        ...old,
                        delay_seconds: Number(e.target.value),
                      }))
                    }
                  >
                    {DELAY_PRESETS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </FieldSelect>
                </FormField>

                <FormField label="Jitter (seconds, 0–300)">
                  <FieldInput
                    type="number"
                    min={0}
                    max={300}
                    value={settingsForm.jitter_seconds}
                    onChange={(e) =>
                      setSettingsForm((old) => ({
                        ...old,
                        jitter_seconds: e.target.value,
                      }))
                    }
                  />
                </FormField>

                {allowPrivateSetting && (
                  <FormField label="Private replies (automatic mode)">
                    <label className="sc-reply-toggle" style={{ minHeight: 38 }}>
                      <input
                        type="checkbox"
                        checked={settingsForm.private_reply_enabled}
                        onChange={(e) =>
                          setSettingsForm((old) => ({
                            ...old,
                            private_reply_enabled: e.target.checked,
                          }))
                        }
                      />
                      Enable private replies
                    </label>
                  </FormField>
                )}
              </div>

              <label className="sc-reply-toggle">
                <input
                  type="checkbox"
                  checked={settingsForm.apply_to_pending}
                  onChange={(e) =>
                    setSettingsForm((old) => ({
                      ...old,
                      apply_to_pending: e.target.checked,
                    }))
                  }
                />
                Apply to pending waiting automatic replies (cancels them when mode is no
                longer automatic)
              </label>

              <label className="sc-reply-toggle">
                <input
                  type="checkbox"
                  checked={settingsForm.working_hours_enabled}
                  onChange={(e) =>
                    setSettingsForm((old) => ({
                      ...old,
                      working_hours_enabled: e.target.checked,
                    }))
                  }
                />
                Restrict automatic replies to working hours
              </label>

              {settingsForm.working_hours_enabled && (
                <div className="sc-settings-grid">
                  <FormField label="Timezone">
                    <FieldInput
                      value={settingsForm.timezone}
                      onChange={(e) =>
                        setSettingsForm((old) => ({ ...old, timezone: e.target.value }))
                      }
                    />
                  </FormField>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <FormField label="Start">
                      <FieldInput
                        type="time"
                        value={settingsForm.start}
                        onChange={(e) =>
                          setSettingsForm((old) => ({ ...old, start: e.target.value }))
                        }
                      />
                    </FormField>
                    <FormField label="End">
                      <FieldInput
                        type="time"
                        value={settingsForm.end}
                        onChange={(e) =>
                          setSettingsForm((old) => ({ ...old, end: e.target.value }))
                        }
                      />
                    </FormField>
                  </div>
                  <FormField label="Active days" className="sc-days-field">
                    <div className="sc-days-row">
                      {WEEKDAYS.map((day) => {
                        const active = settingsForm.days.includes(day);
                        return (
                          <button
                            key={day}
                            type="button"
                            className={`sc-day-chip ${active ? "is-active" : ""}`}
                            onClick={() =>
                              setSettingsForm((old) => ({
                                ...old,
                                days: active
                                  ? old.days.filter((d) => d !== day)
                                  : [...old.days, day],
                              }))
                            }
                          >
                            {day.toUpperCase()}
                          </button>
                        );
                      })}
                    </div>
                  </FormField>
                </div>
              )}

              <div>
                <button
                  type="submit"
                  className="dp-primary-button"
                  disabled={savingSettings}
                >
                  {savingSettings ? "Saving…" : "Save settings"}
                </button>
              </div>
            </form>
          )}
        </Panel>
      )}

      {disconnectTarget && (
        <Modal
          title="Disconnect social account"
          description={`Disconnect ${disconnectTarget.name || disconnectTarget.platform} from this workspace.`}
          onClose={() => !disconnecting && setDisconnectTarget(null)}
          footer={
            <>
              <button
                type="button"
                className="dp-secondary-button"
                disabled={disconnecting}
                onClick={() => setDisconnectTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="dp-primary-button"
                disabled={disconnecting}
                onClick={handleConfirmDisconnect}
              >
                {disconnecting
                  ? "Disconnecting…"
                  : purgeOnDisconnect
                    ? "Disconnect & permanently delete"
                    : "Disconnect"}
              </button>
            </>
          }
        >
          <p style={{ marginTop: 0, fontSize: 13, lineHeight: 1.6 }}>
            <strong>Scheduled posts of this account will be cancelled.</strong> Without
            deleting data, your posts and comments are kept and return if this workspace
            connects the account again within 90 days.
          </p>
          <label className="sc-reply-toggle" style={{ alignItems: "flex-start" }}>
            <input
              type="checkbox"
              checked={purgeOnDisconnect}
              onChange={(e) => setPurgeOnDisconnect(e.target.checked)}
            />
            <span>
              <strong>Delete all posts, comments, and replies now (final).</strong>{" "}
              After connecting again, the old comments will not be imported again.
            </span>
          </label>
        </Modal>
      )}

      {postSettingsTarget && (
        <Modal
          title="Post reply settings"
          description="Override account/workspace settings for this post only."
          onClose={() => !savingPostSettings && setPostSettingsTarget(null)}
          footer={
            <>
              <button
                type="button"
                className="dp-secondary-button"
                disabled={savingPostSettings}
                onClick={handleResetPostSettings}
              >
                Reset to account default
              </button>
              <button
                type="submit"
                form="sc-post-settings-form"
                className="dp-primary-button"
                disabled={savingPostSettings}
              >
                {savingPostSettings ? "Saving…" : "Save post settings"}
              </button>
            </>
          }
        >
          <form
            id="sc-post-settings-form"
            onSubmit={handleSavePostSettings}
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <FormField label="Reply mode">
              <FieldSelect
                value={postSettingsForm.mode}
                onChange={(e) =>
                  setPostSettingsForm((old) => ({ ...old, mode: e.target.value }))
                }
              >
                <option value="suggest">Suggest (AI writes, a person sends)</option>
                <option value="off">Off (AI does nothing by itself)</option>
                {!autoModeDisabled && <option value="auto">Automatic</option>}
              </FieldSelect>
            </FormField>
            <FormField label="Delay (seconds)">
              <FieldSelect
                value={postSettingsForm.delay_seconds}
                onChange={(e) =>
                  setPostSettingsForm((old) => ({
                    ...old,
                    delay_seconds: Number(e.target.value),
                  }))
                }
              >
                {DELAY_PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </FieldSelect>
            </FormField>
          </form>
        </Modal>
      )}
    </div>
  );
}
