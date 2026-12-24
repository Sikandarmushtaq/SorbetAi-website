import { channelsApi } from './channels.api';
import { apiRequest, DashboardApiError } from "../apiClient";
import { CURRENT_WORKSPACE_PATH, requiredApiPath } from "../apiConfig";

const basePath = () =>
  requiredApiPath(
    process.env.REACT_APP_API_CHATS_PATH,
    "REACT_APP_API_CHATS_PATH",
  );

function buildPath(id, suffix = "", query = {}) {
  const base = basePath();

  const path = `${base}${id ? `/${encodeURIComponent(id)}` : ""}${suffix}`;

  const params = new URLSearchParams();

  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      params.set(key, String(value));
    }
  });

  const search = params.toString();

  return search ? `${path}?${search}` : path;
}

function workspaceHeaders(workspaceId) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(workspaceId || ""))) {
    throw new DashboardApiError("Current workspace is unavailable.", "WORKSPACE_INVALID", 403);
  }
  return { "X-Workspace-Id": workspaceId };
}

export async function resolveChatWorkspace(selectedId, signal) {
  const info = await apiRequest(CURRENT_WORKSPACE_PATH, {
    headers: selectedId ? workspaceHeaders(selectedId) : undefined,
    signal,
  });
  const workspace = info?.workspace || info;
  workspaceHeaders(workspace?.id);
  if (selectedId && String(workspace.id).toLowerCase() !== String(selectedId).toLowerCase()) {
    throw new DashboardApiError("The selected workspace could not be verified.", "WORKSPACE_INVALID", 403);
  }
  return { id: workspace.id, info };
}

export function createChatsApi(workspaceId) {
  const headers = workspaceId ? workspaceHeaders(workspaceId) : undefined;
  function request(method, id, suffix = "", body, query = {}, signal, options = {}) {
    return apiRequest(buildPath(id, suffix, query), {
      method,
      body,
      signal,
      headers,
      requireSuccess: true,
      ...options,
    });
  }

function validateVersion(version) {
  if (!Number.isInteger(version) || version < 0) {
    throw new Error(
      "Conversation version is unavailable. Refresh the conversation.",
    );
  }

  return version;
}

return {
  isConfigured: () => Boolean(process.env.REACT_APP_API_CHATS_PATH),

  /* ==========================================
     CONVERSATION LIST
     ========================================== */

  list: ({
    endpoint_id,
    search,
    channel,
    status,
    control_mode,
    assigned,
    unread,
    cursor,
    limit = 25,
    signal,
  } = {}) =>
    request(
      "GET",
      null,
      "",
      undefined,
      {
        endpoint_id,
        search: search?.trim() || undefined,
        channel,
        status,
        control_mode,
        assigned,
        unread,
        cursor,
        limit,
      },
      signal,
    ),

  /* ==========================================
     CONVERSATION DETAIL
     ========================================== */

  get: (id, signal) => request("GET", id, "", undefined, {}, signal),

  /* ==========================================
     MESSAGE HISTORY
     ========================================== */

  messages: (id, { before_seq, after_seq, limit = 50, signal } = {}) =>
    request(
      "GET",
      id,
      "/messages",
      undefined,
      {
        before_seq,
        after_seq,
        limit,
      },
      signal,
    ),

  /* ==========================================
     SEND STAFF MESSAGE
     ========================================== */

  templates: (endpointId, refresh = false, signal) => channelsApi.templates(endpointId, refresh, signal, workspaceId),

  sendMessage: (id, body) =>
    request("POST", id, "/messages", {
      message_type: "text",
      ...body,
    }),

  undo: (id, messageId) => request("POST", id, `/messages/${encodeURIComponent(messageId)}/undo`),
  editMessage: (id, messageId, text) => request("PATCH", id, `/messages/${encodeURIComponent(messageId)}`, { text }),
  deleteMessageForEveryone: (id, messageId) => request("DELETE", id, `/messages/${encodeURIComponent(messageId)}`, undefined, { scope: "everyone" }),
  messageRevisions: (id, messageId, signal) => request("GET", id, `/messages/${encodeURIComponent(messageId)}/revisions`, undefined, {}, signal),
  deleteMessageForMe: (id, messageId) => request("DELETE", id, `/messages/${encodeURIComponent(messageId)}`, undefined, { scope: "me" }),

  // Upload a single attachment; FormData lets the browser set the multipart boundary.
  upload: (id, file, kind, signal, { voice = false, onUploadProgress } = {}) => {
    const body = new FormData();
    body.append("file", file);
    if (kind) body.append("kind", kind);
    if (voice) body.append("voice", "true");
    return request("POST", id, "/attachments", body, {}, signal, { timeout: 60000, onUploadProgress });
  },

  download: (id, attachmentId, signal) =>
    request("GET", id, `/attachments/${encodeURIComponent(attachmentId)}/download`, undefined, {}, signal),

  /* ==========================================
     ACCEPT WAITING HANDOVER
     ========================================== */

  accept: (id, version) =>
    request("POST", id, "/accept", {
      expected_control_version: validateVersion(version),
    }),

  /* ==========================================
     HUMAN TAKEOVER
     ========================================== */

  takeover: (id, version) =>
    request("POST", id, "/takeover", {
      expected_control_version: validateVersion(version),
    }),

  /* ==========================================
     RETURN TO AI
     ========================================== */

  returnToAI: (id, version) =>
    request("POST", id, "/return-to-ai", {
      expected_control_version: validateVersion(version),
    }),

  /* ==========================================
     STAFF TYPING
     ========================================== */

  typing: (id, active) =>
    request("POST", id, "/typing", {
      active: Boolean(active),
    }),

  /* ==========================================
     MARK READ
     ========================================== */

  markRead: (id, throughSeq) =>
    request("POST", id, "/read", {
      through_seq: throughSeq,
    }),

  /* ==========================================
     ASSIGN CONVERSATION
     ========================================== */

  assign: (id, userId) =>
    request("POST", id, "/assign", {
      user_id: userId,
    }),

  /* ==========================================
     CLOSE / REOPEN
     ========================================== */

  close: (id) => request("POST", id, "/close"),

  reopen: (id) => request("POST", id, "/reopen"),

  /* ==========================================
     RESEND FAILED MESSAGE
     ========================================== */

  resend: (id, messageId, clientMessageId) =>
    request("POST", id, `/messages/${encodeURIComponent(messageId)}/resend`, {
      client_message_id: clientMessageId,
    }),

  /* ==========================================
     DELETE CONVERSATION
     ========================================== */

  deleteConversation: (id) => request("DELETE", id),

  /* ==========================================
     DOWNLOAD PDF TRANSCRIPT
     ========================================== */

  downloadConversation: async (id) => {
    const result = await apiRequest(
      buildPath(id, "/export", {
        format: "pdf",
      }),
      {
        method: "GET",
        headers,
        responseType: "blob",
        expectedStatus: 200,
        requireSuccess: false,
      },
    );

    if (!(result instanceof Blob) || result.size === 0) {
      throw new Error("The server did not return a valid PDF.");
    }

    const signature = await result.slice(0, 5).text();

    if (signature !== "%PDF-") {
      throw new Error("The downloaded file is not a valid PDF.");
    }

    return new Blob([result], {
      type: "application/pdf",
    });
  },
};
}

// Preserve existing Orders and other legacy read callers. Chats uses a verified scoped instance.
export const chatsApi = createChatsApi();