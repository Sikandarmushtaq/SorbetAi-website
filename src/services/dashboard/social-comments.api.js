import { apiRequest, DashboardApiError } from "../apiClient";
import { API_ORIGIN, CURRENT_WORKSPACE_PATH, requiredApiPath } from "../apiConfig";

const SOCIAL_BASE_PATH = () =>
  process.env.REACT_APP_API_SOCIAL_COMMENTS_PATH
    ? requiredApiPath(
        process.env.REACT_APP_API_SOCIAL_COMMENTS_PATH,
        "REACT_APP_API_SOCIAL_COMMENTS_PATH",
      )
    : `${CURRENT_WORKSPACE_PATH}/social`;

const PUBLIC_DELETION_BASE_PATH = () =>
  process.env.REACT_APP_API_SOCIAL_DATA_DELETION_PATH
    ? requiredApiPath(
        process.env.REACT_APP_API_SOCIAL_DATA_DELETION_PATH,
        "REACT_APP_API_SOCIAL_DATA_DELETION_PATH",
      )
    : "/api/v1/public/meta/data-deletion";

const seg = encodeURIComponent;

const ONBOARDING_STORAGE_KEY = "bellbee:social-onboarding";
const WIZARD_STORAGE_KEY = "bellbee:social-wizard-id";
const REPLY_PENDING_PREFIX = "bellbee:social-reply-pending:";

export function saveSocialOnboardingContext({
  workspaceId,
  platform,
  connectionId,
  wizardId,
  wizardConfiguration,
}) {
  try {
    window.sessionStorage.setItem(
      ONBOARDING_STORAGE_KEY,
      JSON.stringify({
        workspaceId: workspaceId || "",
        platform: platform || "",
        connectionId: connectionId || "",
        wizardId: wizardId || "",
        wizardConfiguration: wizardConfiguration || "",
        savedAt: Date.now(),
      }),
    );
  } catch {
    /* sessionStorage unavailable */
  }
}

export function readSocialOnboardingContext() {
  try {
    const raw = window.sessionStorage.getItem(ONBOARDING_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function clearSocialOnboardingContext() {
  try {
    window.sessionStorage.removeItem(ONBOARDING_STORAGE_KEY);
  } catch {
    /* sessionStorage unavailable */
  }
}

export function saveSocialWizardId(wizardId) {
  try {
    if (wizardId) window.sessionStorage.setItem(WIZARD_STORAGE_KEY, String(wizardId));
    else window.sessionStorage.removeItem(WIZARD_STORAGE_KEY);
  } catch {
    /* sessionStorage unavailable */
  }
}

export function readSocialWizardId() {
  try {
    return window.sessionStorage.getItem(WIZARD_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function savePendingSocialReply(commentId, kind, payload) {
  try {
    window.sessionStorage.setItem(
      `${REPLY_PENDING_PREFIX}${commentId}:${kind}`,
      JSON.stringify(payload),
    );
  } catch {
    /* sessionStorage unavailable */
  }
}

export function readPendingSocialReply(commentId, kind) {
  try {
    const raw = window.sessionStorage.getItem(
      `${REPLY_PENDING_PREFIX}${commentId}:${kind}`,
    );
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function clearPendingSocialReply(commentId, kind) {
  try {
    window.sessionStorage.removeItem(`${REPLY_PENDING_PREFIX}${commentId}:${kind}`);
  } catch {
    /* sessionStorage unavailable */
  }
}

function withQuery(path, params) {
  const query = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") query.set(k, String(v));
  });
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}

export const socialCommentsApi = {
  // 3, 5 & 6. Connections, Status & Assets
  listConnections: (signal) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/connections`, { signal }),

  getConnectStatus: (signal) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/connect/status`, { signal }),

  listAssets: (signal) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/assets`, { signal }),

  syncConnection: (connectionId) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/connections/${seg(connectionId)}/sync`, {
      method: "POST",
    }),

  disconnectConnection: (connectionId, { purge = false } = {}) =>
    apiRequest(
      withQuery(`${SOCIAL_BASE_PATH()}/connections/${seg(connectionId)}`, {
        purge: purge ? "true" : undefined,
      }),
      { method: "DELETE" },
    ),

  // 4. Connect / Reauthorize flow
  startConnect: ({ platform, connection_id } = {}) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/connect/start`, {
      method: "POST",
      body: {
        platform,
        ...(connection_id ? { connection_id } : {}),
      },
    }),

  listSessionAccounts: (sessionId, signal) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/connect/sessions/${seg(sessionId)}/accounts`, {
      signal,
    }),

  confirmSessionAccount: (sessionId, externalId) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/connect/sessions/${seg(sessionId)}/confirm`, {
      method: "POST",
      body: { external_id: externalId },
    }),

  // 5. Connect Wizard
  startWizard: (capabilities) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/connect/wizard`, {
      method: "POST",
      body: { capabilities },
    }),

  getWizard: (wizardId, signal) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/connect/wizard/${seg(wizardId)}`, { signal }),

  skipWizardStep: (wizardId, configuration) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/connect/wizard/${seg(wizardId)}/skip`, {
      method: "POST",
      body: { configuration },
    }),

  retryWizardStep: (wizardId, configuration) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/connect/wizard/${seg(wizardId)}/retry`, {
      method: "POST",
      body: { configuration },
    }),

  failWizardStep: (wizardId, configuration, error) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/connect/wizard/${seg(wizardId)}/fail`, {
      method: "POST",
      body: {
        configuration,
        error: String(error || "Login failed").slice(0, 300),
      },
    }),

  // 7. Posts & Comments (including All-Comments Inbox + Moderation)
  listPosts: ({ connection_id, channel, sort_by, cursor } = {}, signal) =>
    apiRequest(
      withQuery(`${SOCIAL_BASE_PATH()}/posts`, {
        connection_id,
        channel,
        sort_by,
        cursor,
      }),
      { signal },
    ),

  getPost: (postId, signal) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/posts/${seg(postId)}`, { signal }),

  listPostComments: (postId, { status, sort_by } = {}, signal) =>
    apiRequest(
      withQuery(`${SOCIAL_BASE_PATH()}/posts/${seg(postId)}/comments`, {
        status,
        sort_by,
      }),
      { signal },
    ),

  listAllComments: (
    { status, channel, connection_id, sort_by, limit, cursor } = {},
    signal,
  ) =>
    apiRequest(
      withQuery(`${SOCIAL_BASE_PATH()}/comments`, {
        status,
        channel,
        connection_id,
        sort_by,
        limit,
        cursor,
      }),
      { signal },
    ),

  hideComment: (commentId) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/comments/${seg(commentId)}/hide`, {
      method: "POST",
    }),

  unhideComment: (commentId) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/comments/${seg(commentId)}/unhide`, {
      method: "POST",
    }),

  ignoreComment: (commentId) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/comments/${seg(commentId)}/ignore`, {
      method: "POST",
    }),

  // 8. Suggestions & Idempotent Reply
  suggestReplies: (commentId) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/comments/${seg(commentId)}/suggestions`, {
      method: "POST",
    }),

  acceptSuggestion: (suggestionId, body, idempotencyKey) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/suggestions/${seg(suggestionId)}/accept`, {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body,
    }),

  rejectSuggestion: (suggestionId) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/suggestions/${seg(suggestionId)}/reject`, {
      method: "POST",
    }),

  sendReply: (commentId, body, idempotencyKey) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/comments/${seg(commentId)}/reply`, {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body,
    }),

  // 9. Create, Publish & Schedule Posts (Drafts & Publications)
  listDrafts: ({ status, limit } = {}, signal) =>
    apiRequest(withQuery(`${SOCIAL_BASE_PATH()}/drafts`, { status, limit }), {
      signal,
    }),

  getDraft: (draftId, signal) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/drafts/${seg(draftId)}`, { signal }),

  createDraft: (body) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/drafts`, {
      method: "POST",
      body,
    }),

  updateDraft: (draftId, body) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/drafts/${seg(draftId)}`, {
      method: "PATCH",
      body,
    }),

  deleteDraft: (draftId) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/drafts/${seg(draftId)}`, {
      method: "DELETE",
    }),

  uploadDraftMedia: (draftId, file) => {
    const form = new FormData();
    form.append("file", file);
    return apiRequest(`${SOCIAL_BASE_PATH()}/drafts/${seg(draftId)}/media`, {
      method: "POST",
      body: form,
    });
  },

  generateDraftCaptions: (draftId, body) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/drafts/${seg(draftId)}/captions`, {
      method: "POST",
      body,
    }),

  chooseDraftCaption: (draftId, generationId, chosenIndex) =>
    apiRequest(
      `${SOCIAL_BASE_PATH()}/drafts/${seg(draftId)}/captions/${seg(generationId)}/choose`,
      {
        method: "POST",
        body: { chosen_index: chosenIndex },
      },
    ),

  approveDraft: (draftId) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/drafts/${seg(draftId)}/approve`, {
      method: "POST",
    }),

  publishDraft: (draftId, idempotencyKey) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/drafts/${seg(draftId)}/publish`, {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
    }),

  scheduleDraft: (draftId, body, idempotencyKey) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/drafts/${seg(draftId)}/schedule`, {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body,
    }),

  unscheduleDraft: (draftId) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/drafts/${seg(draftId)}/unschedule`, {
      method: "POST",
    }),

  listPublications: ({ draft_id } = {}, signal) =>
    apiRequest(withQuery(`${SOCIAL_BASE_PATH()}/publications`, { draft_id }), {
      signal,
    }),

  retryPublication: (publicationId) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/publications/${seg(publicationId)}/retry`, {
      method: "POST",
    }),

  // 10. Settings & Scheduled Replies
  getSettings: (connectionId, signal) =>
    apiRequest(
      withQuery(`${SOCIAL_BASE_PATH()}/settings`, { connection_id: connectionId }),
      { signal },
    ),

  saveSettings: (body, connectionId) =>
    apiRequest(
      withQuery(`${SOCIAL_BASE_PATH()}/settings`, { connection_id: connectionId }),
      { method: "PUT", body },
    ),

  savePostSettings: (postId, body) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/posts/${seg(postId)}/settings`, {
      method: "PUT",
      body,
    }),

  patchPostReplyMode: (postId, { mode, apply_to_pending = false }) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/posts/${seg(postId)}/reply-mode`, {
      method: "PATCH",
      body: { mode, apply_to_pending },
    }),

  resetPostSettings: (postId) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/posts/${seg(postId)}/settings`, {
      method: "DELETE",
    }),

  listScheduledReplies: ({ status } = {}, signal) =>
    apiRequest(withQuery(`${SOCIAL_BASE_PATH()}/scheduled-replies`, { status }), {
      signal,
    }),

  updateScheduledReply: (id, replyText) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/scheduled-replies/${seg(id)}`, {
      method: "PATCH",
      body: { reply_text: replyText },
    }),

  cancelScheduledReply: (id) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/scheduled-replies/${seg(id)}/cancel`, {
      method: "POST",
    }),

  sendScheduledReplyNow: (id) =>
    apiRequest(`${SOCIAL_BASE_PATH()}/scheduled-replies/${seg(id)}/send-now`, {
      method: "POST",
    }),
};

// 12. Public Data Deletion Status — MUST NOT send Authorization or X-Workspace-Id, MUST NOT cache.
export async function fetchPublicDataDeletionStatus(code, signal) {
  const cleanCode = String(code || "").trim();
  if (!cleanCode) {
    throw new DashboardApiError("Missing confirmation code.", "SOCIAL_404", 404);
  }
  const url = `${API_ORIGIN}${PUBLIC_DELETION_BASE_PATH()}/${seg(cleanCode)}`;
  let response;
  try {
    response = await fetch(url, {
      method: "GET",
      cache: "no-store",
      credentials: "omit",
      headers: { Accept: "application/json" },
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new DashboardApiError("Request cancelled.", "REQUEST_CANCELLED", 0);
    }
    throw new DashboardApiError(
      "Unable to check deletion status right now.",
      "NETWORK_ERROR",
      0,
    );
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok || payload?.success === false) {
    throw new DashboardApiError(
      payload?.message || "Request failed.",
      payload?.code ||
        (response.status === 404
          ? "SOCIAL_404"
          : response.status === 429
            ? "RATE_LIMIT_429"
            : "REQUEST_FAILED"),
      response.status,
      url,
      payload?.errors || null,
      payload?.data || null,
    );
  }

  return payload?.data ?? payload;
}
