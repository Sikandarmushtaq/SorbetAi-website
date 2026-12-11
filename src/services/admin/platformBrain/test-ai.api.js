import {
  requiredPlatformPath,
} from './platform.api';

import {
  apiRequest,
  apiStreamRequest,
} from './platform.api';

/* ==========================================
   ENVIRONMENT CONFIGURATION
   ========================================== */

const BASE = requiredPlatformPath(
  process.env.REACT_APP_API_ADMIN_BRAIN_TEST_PATH,
  'REACT_APP_API_ADMIN_BRAIN_TEST_PATH'
);

const id = value =>
  encodeURIComponent(String(value));

/* ==========================================
   TEST AI API
   ========================================== */

export const testAiApi = {
  isConfigured: () => true,

  /* CREATE CHANNEL-SPECIFIC SESSION */

  createSession: (
    channel = 'webchat'
  ) => {
    if (
      channel !== 'webchat'
    ) {
      throw new Error(
        'New platform tests must use Website Chat.'
      );
    }

    return apiRequest(
      `${BASE}/sessions`,
      {
        method: 'POST',
        body: { channel },
      }
    );
  },

  /* PAGINATED SESSION LIST */

  sessions: ({
    page = 1,
    page_size = 20,
    signal,
  } = {}) =>
    apiRequest(
      `${BASE}/sessions?${
        new URLSearchParams({
          page,
          page_size,
        })
      }`,
      { signal }
    ),

  /* SESSION DETAILS */

  getSession: (
    sessionId,
    {
      page = 1,
      page_size = 50,
      signal,
    } = {}
  ) =>
    apiRequest(
      `${BASE}/sessions/${id(sessionId)}?${
        new URLSearchParams({
          page,
          page_size,
        })
      }`,
      { signal }
    ),

  /* ==========================================
     COMPLETE SESSION HISTORY

     Preserve structured blocks on every
     page. Never silently truncate history.
     ========================================== */

  async fullSession(sessionId) {
    const messages = [];
    const seen = new Set();

    let session;
    let total;

    for (
      let page = 1;
      page <= 100;
      page += 1
    ) {
      const data =
        await testAiApi.getSession(
          sessionId,
          {
            page,
            page_size: 200,
          }
        );

      const history =
        data?.messages;

      if (
        String(data?.id) !==
          String(sessionId) ||

        !Array.isArray(
          history?.items
        ) ||

        !Number.isInteger(
          history.total
        ) ||

        history.total < 0
      ) {
        throw new Error(
          'Invalid Test AI history response.'
        );
      }

      if (
        session &&
        (
          history.total !== total ||
          data.channel !== session.channel
        )
      ) {
        throw new Error(
          'The session changed while loading. Refresh history.'
        );
      }

      session = data;
      total = history.total;

      for (const item of history.items) {
        if (
          !item.id ||
          seen.has(item.id)
        ) {
          throw new Error(
            'Test AI history changed while loading. Refresh history.'
          );
        }

        seen.add(item.id);
        messages.push(item);
      }

      if (messages.length === total) {
        return {
          ...session,

          messages: {
            ...history,
            items: messages,
          },
        };
      }

      if (
        !history.items.length ||
        messages.length > total
      ) {
        throw new Error(
          'Incomplete Test AI history. Refresh history.'
        );
      }
    }

    throw new Error(
      'Test AI history is too large to load in one view.'
    );
  },

  /* JSON MESSAGE RESPONSE */

  message: (
    sessionId,
    clientMessageId,
    text
  ) =>
    apiRequest(
      `${BASE}/sessions/${id(sessionId)}/messages`,
      {
        method: 'POST',

        body: {
          client_message_id:
            clientMessageId,

          text,
        },
      }
    ),

  /* AUTHENTICATED SSE STREAM */

  streamMessage: (
    sessionId,
    clientMessageId,
    text,
    onProgress,
    signal
  ) =>
    apiStreamRequest(
      `${BASE}/sessions/${id(sessionId)}/messages/stream`,
      {
        body: {
          client_message_id:
            clientMessageId,

          text,
        },

        onProgress,
        signal,
      }
    ),

  /* RESET SESSION */

  reset: sessionId =>
    apiRequest(
      `${BASE}/sessions/${id(sessionId)}/reset`,
      {
        method: 'POST',
        body: {},
      }
    ),

  /* DELETE SESSION */

  remove: sessionId =>
    apiRequest(
      `${BASE}/sessions/${id(sessionId)}`,
      {
        method: 'DELETE',
      }
    ),

  /* ANSWER EXPLANATION */

  explain: (
    sessionId,
    messageId
  ) =>
    apiRequest(
      `${BASE}/sessions/${id(sessionId)}/messages/${id(messageId)}/explain`
    ),
};