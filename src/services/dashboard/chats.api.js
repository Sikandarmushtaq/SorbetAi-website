import { apiRequest } from '../apiClient';
import { requiredApiPath } from '../apiConfig';

const basePath = () =>
  requiredApiPath(
    process.env.REACT_APP_API_CHATS_PATH,
    'REACT_APP_API_CHATS_PATH'
  );

function buildPath(
  id,
  suffix = '',
  query = {}
) {
  const base = basePath();

  const path = `${base}${
    id ? `/${encodeURIComponent(id)}` : ''
  }${suffix}`;

  const params = new URLSearchParams();

  Object.entries(query).forEach(
    ([key, value]) => {
      if (
        value !== undefined &&
        value !== null &&
        value !== ''
      ) {
        params.set(key, String(value));
      }
    }
  );

  const search = params.toString();

  return search
    ? `${path}?${search}`
    : path;
}

function request(
  method,
  id,
  suffix = '',
  body,
  query = {},
  signal
) {
  return apiRequest(
    buildPath(id, suffix, query),
    {
      method,
      body,
      signal,
      requireSuccess: true,
    }
  );
}

function validateVersion(version) {
  if (
    !Number.isInteger(version) ||
    version < 0
  ) {
    throw new Error(
      'Conversation version is unavailable. Refresh the conversation.'
    );
  }

  return version;
}

export const chatsApi = {
  isConfigured: () =>
    Boolean(process.env.REACT_APP_API_CHATS_PATH),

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
      'GET',
      null,
      '',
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
      signal
    ),

  /* ==========================================
     CONVERSATION DETAIL
     ========================================== */

  get: (id, signal) =>
    request(
      'GET',
      id,
      '',
      undefined,
      {},
      signal
    ),

  /* ==========================================
     MESSAGE HISTORY
     ========================================== */

  messages: (
    id,
    {
      before_seq,
      after_seq,
      limit = 50,
      signal,
    } = {}
  ) =>
    request(
      'GET',
      id,
      '/messages',
      undefined,
      {
        before_seq,
        after_seq,
        limit,
      },
      signal
    ),

  /* ==========================================
     SEND STAFF MESSAGE
     ========================================== */

  sendMessage: (id, body) =>
    request(
      'POST',
      id,
      '/messages',
      {
        message_type: 'text',
        ...body,
      }
    ),

  /* ==========================================
     ACCEPT WAITING HANDOVER
     ========================================== */

  accept: (id, version) =>
    request(
      'POST',
      id,
      '/accept',
      {
        expected_control_version:
          validateVersion(version),
      }
    ),

  /* ==========================================
     HUMAN TAKEOVER
     ========================================== */

  takeover: (id, version) =>
    request(
      'POST',
      id,
      '/takeover',
      {
        expected_control_version:
          validateVersion(version),
      }
    ),

  /* ==========================================
     RETURN TO AI
     ========================================== */

  returnToAI: (id, version) =>
    request(
      'POST',
      id,
      '/return-to-ai',
      {
        expected_control_version:
          validateVersion(version),
      }
    ),

  /* ==========================================
     STAFF TYPING
     ========================================== */

  typing: (id, active) =>
    request(
      'POST',
      id,
      '/typing',
      {
        active: Boolean(active),
      }
    ),

  /* ==========================================
     MARK READ
     ========================================== */

  markRead: (id, throughSeq) =>
    request(
      'POST',
      id,
      '/read',
      {
        through_seq: throughSeq,
      }
    ),

  /* ==========================================
     ASSIGN CONVERSATION
     ========================================== */

  assign: (id, userId) =>
    request(
      'POST',
      id,
      '/assign',
      {
        user_id: userId,
      }
    ),

  /* ==========================================
     CLOSE / REOPEN
     ========================================== */

  close: id =>
    request(
      'POST',
      id,
      '/close'
    ),

  reopen: id =>
    request(
      'POST',
      id,
      '/reopen'
    ),

  /* ==========================================
     RESEND FAILED MESSAGE
     ========================================== */

  resend: (
    id,
    messageId,
    clientMessageId
  ) =>
    request(
      'POST',
      id,
      `/messages/${encodeURIComponent(
        messageId
      )}/resend`,
      {
        client_message_id: clientMessageId,
      }
    ),

  /* ==========================================
     DELETE CONVERSATION
     ========================================== */

  deleteConversation: id =>
    request(
      'DELETE',
      id
    ),

  /* ==========================================
     DOWNLOAD PDF TRANSCRIPT
     ========================================== */

  downloadConversation: async id => {
    const result = await apiRequest(
      buildPath(
        id,
        '/export',
        {
          format: 'pdf',
        }
      ),
      {
        method: 'GET',
        responseType: 'blob',
        expectedStatus: 200,
        requireSuccess: false,
      }
    );

    if (
      !(result instanceof Blob) ||
      result.size === 0
    ) {
      throw new Error(
        'The server did not return a valid PDF.'
      );
    }

    const signature = await result
      .slice(0, 5)
      .text();

    if (signature !== '%PDF-') {
      throw new Error(
        'The downloaded file is not a valid PDF.'
      );
    }

    return new Blob(
      [result],
      {
        type: 'application/pdf',
      }
    );
  },
};