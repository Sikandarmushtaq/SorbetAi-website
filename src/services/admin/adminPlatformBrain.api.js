import {
  apiRequest,
  apiStreamRequest,
  DashboardApiError,
} from '../apiClient';

const paths = {
  workspace:
    process.env.REACT_APP_API_ADMIN_PLATFORM_WORKSPACE_PATH,

  profile:
    process.env.REACT_APP_API_ADMIN_PLATFORM_PROFILE_PATH,

  overview:
    process.env.REACT_APP_API_ADMIN_BRAIN_OVERVIEW_PATH,

  setup:
    process.env.REACT_APP_API_ADMIN_BRAIN_SETUP_PATH,

  hours:
    process.env.REACT_APP_API_ADMIN_BRAIN_HOURS_PATH,

  bookingRules:
    process.env.REACT_APP_API_ADMIN_BRAIN_BOOKING_RULES_PATH,

  specialHours:
    process.env.REACT_APP_API_ADMIN_BRAIN_SPECIAL_HOURS_PATH,

  staff:
    process.env.REACT_APP_API_ADMIN_BRAIN_STAFF_PATH,

  locations:
    process.env.REACT_APP_API_ADMIN_BRAIN_LOCATIONS_PATH,

  config:
    process.env.REACT_APP_API_ADMIN_BRAIN_CONFIG_PATH,

  knowledge:
    process.env.REACT_APP_API_ADMIN_BRAIN_KNOWLEDGE_PATH,

  faqs:
    process.env.REACT_APP_API_ADMIN_BRAIN_FAQS_PATH,

  promotions:
    process.env.REACT_APP_API_ADMIN_BRAIN_PROMOTIONS_PATH,

  documents:
    process.env.REACT_APP_API_ADMIN_BRAIN_DOCUMENTS_PATH,

  website:
    process.env.REACT_APP_API_ADMIN_BRAIN_WEBSITE_PATH,

  training:
    process.env.REACT_APP_API_ADMIN_BRAIN_TRAINING_PATH,

  test:
    process.env.REACT_APP_API_ADMIN_BRAIN_TEST_PATH,
};

function endpoint(key, segments = [], query = {}) {
  const base = String(paths[key] || '')
    .trim()
    .replace(/\/+$/, '');

  if (
    !/^\/api\/v1\/admin\/platform\/[a-zA-Z0-9_/-]+$/.test(base) ||
    base.includes('//')
  ) {
    throw new DashboardApiError(
      'The platform AI Brain endpoint is unavailable.',
      'ENDPOINT_NOT_CONFIGURED'
    );
  }

  const suffix = segments.map(segment => {
    const value = String(segment ?? '').trim();

    if (
      !value ||
      value === '.' ||
      value === '..' ||
      /[/\\?#]/.test(value)
    ) {
      throw new DashboardApiError(
        'Invalid resource identifier.',
        'INVALID_IDENTIFIER'
      );
    }

    return encodeURIComponent(value);
  }).join('/');

  const params = new URLSearchParams();

  Object.entries(query || {}).forEach(([name, value]) => {
    if (
      value !== undefined &&
      value !== null &&
      value !== ''
    ) {
      params.set(name, String(value));
    }
  });

  const search = params.toString();

  return (
    base +
    (suffix ? `/${suffix}` : '') +
    (search ? `?${search}` : '')
  );
}

function request(
  key,
  {
    method = 'GET',
    segments = [],
    query = {},
    body,
    signal,
  } = {}
) {
  return apiRequest(
    endpoint(key, segments, query),
    {
      method,
      body,
      signal,
      requireSuccess: true,
    }
  );
}

const get = (key, query, signal) =>
  request(key, { query, signal });

const update = (key, body, method = 'PATCH', query) =>
  request(key, {
    method,
    body,
    query,
  });

function collection(key) {
  return {
    list: (query, signal) =>
      get(key, query, signal),

    create: body =>
      request(key, {
        method: 'POST',
        body,
      }),

    update: (id, body) =>
      request(key, {
        method: 'PATCH',
        segments: [id],
        body,
      }),

    remove: id =>
      request(key, {
        method: 'DELETE',
        segments: [id],
      }),
  };
}

function knowledgeAction(id, action, body) {
  return request('knowledge', {
    method: 'POST',
    segments: ['items', id, action],
    body,
  });
}

export const adminPlatformBrainApi = {
  request,

  // 4 platform workspace and profile operations.

  workspace: {
    get: signal => get('workspace', {}, signal),
    update: body => update('workspace', body),
  },

  profile: {
    get: signal => get('profile', {}, signal),
    update: body => update('profile', body),
  },

  // Setup, hours and booking configuration.

  overview: signal =>
    get('overview', {}, signal),

  setup: {
    get: signal => get('setup', {}, signal),
    save: body => update('setup', body, 'PUT'),
  },

  config: {
    get: signal => get('config', {}, signal),
    save: body => update('config', body),
  },

  hours: {
    get: (locationId, signal) =>
      get('hours', {
        location_id: locationId,
      }, signal),

    save: (schedule, locationId) =>
      update(
        'hours',
        { schedule },
        'PUT',
        { location_id: locationId }
      ),
  },

  bookingRules: {
    get: signal =>
      get('bookingRules', {}, signal),

    save: body =>
      update('bookingRules', body, 'PUT'),
  },

  specialHours: {
    list: (locationId, signal) =>
      get('specialHours', {
        location_id: locationId,
      }, signal),

    create: body =>
      request('specialHours', {
        method: 'POST',
        body,
      }),

    remove: id =>
      request('specialHours', {
        method: 'DELETE',
        segments: [id],
      }),
  },

  staff: collection('staff'),
  locations: collection('locations'),

  // Knowledge sources.

  faqs: collection('faqs'),
  promotions: collection('promotions'),
  training: collection('training'),

  documents: {
    ...collection('documents'),

    get: (id, signal) =>
      request('documents', {
        segments: [id],
        signal,
      }),

    upload: ({
      file,
      title,
      description,
      allow_whatsapp_share,
    }) => {
      if (!file) {
        throw new Error('Select a document.');
      }

      const form = new FormData();

      form.append('file', file);
      form.append('title', title.trim());

      if (description !== undefined) {
        form.append('description', description);
      }

      if (allow_whatsapp_share !== undefined) {
        form.append(
          'allow_whatsapp_share',
          String(allow_whatsapp_share)
        );
      }

      return request('documents', {
        method: 'POST',
        body: form,
      });
    },

    downloadUrl: id =>
      request('documents', {
        method: 'POST',
        segments: [id, 'download-url'],
      }),
  },

  website: {
    get: signal =>
      get('website', {}, signal),

    crawl: url =>
      request('website', {
        method: 'POST',
        segments: ['crawl'],
        body: { url },
      }),

    remove: () =>
      request('website', {
        method: 'DELETE',
      }),
  },

  // Knowledge overview, search and review.

  knowledge: {
    overview: signal =>
      request('knowledge', {
        segments: ['overview'],
        signal,
      }),

    applicability: (section, isApplicable) =>
      request('knowledge', {
        method: 'PATCH',
        segments: ['applicability'],
        body: {
          section,
          is_applicable: isApplicable,
        },
      }),

    items: (query, signal) =>
      request('knowledge', {
        segments: ['items'],
        query,
        signal,
      }),

    item: (id, query, signal) =>
      request('knowledge', {
        segments: ['items', id],
        query,
        signal,
      }),

    processing: (query, signal) =>
      request('knowledge', {
        segments: ['processing-status'],
        query,
        signal,
      }),

    search: (body, signal) =>
      request('knowledge', {
        method: 'POST',
        segments: ['search'],
        body,
        signal,
      }),

    retrieval: (question, signal) =>
      request('knowledge', {
        method: 'POST',
        segments: ['test-retrieval'],
        body: { question },
        signal,
      }),

    review: (id, query, signal) =>
      request('knowledge', {
        segments: ['items', id, 'review'],
        query,
        signal,
      }),

    saveCorrection: (id, version, content) =>
      request('knowledge', {
        method: 'PUT',
        segments: ['items', id, 'correction'],
        body: {
          expected_version: version,
          content,
        },
      }),

    removeCorrection: (id, version) =>
      request('knowledge', {
        method: 'DELETE',
        segments: ['items', id, 'correction'],
        query: {
          expected_version: version,
        },
      }),

    accept: (id, version, extractionHash) =>
      knowledgeAction(id, 'accept', {
        expected_version: version,
        extraction_hash: extractionHash,
        acknowledged: true,
      }),

    approve: (id, version) =>
      knowledgeAction(id, 'approve', {
        expected_version: version,
      }),

    reject: (id, version) =>
      knowledgeAction(id, 'reject', {
        expected_version: version,
      }),

    reindex: (
      id,
      version,
      {
        reExtract = false,
        removeCorrection = false,
      } = {}
    ) =>
      knowledgeAction(id, 'reindex', {
        expected_version: version,
        re_extract: reExtract,
        remove_correction: removeCorrection,
      }),
  },

  // 8 Test AI operations.

  test: {
    sessions: (query, signal) =>
      request('test', {
        segments: ['sessions'],
        query,
        signal,
      }),

    create: channel =>
      request('test', {
        method: 'POST',
        segments: ['sessions'],
        body: { channel },
      }),

    session: (id, query, signal) =>
      request('test', {
        segments: ['sessions', id],
        query,
        signal,
      }),

    remove: id =>
      request('test', {
        method: 'DELETE',
        segments: ['sessions', id],
      }),

    message: (id, clientMessageId, text) =>
      request('test', {
        method: 'POST',
        segments: ['sessions', id, 'messages'],
        body: {
          client_message_id: clientMessageId,
          text,
        },
      }),

    stream: (
      id,
      clientMessageId,
      text,
      onProgress,
      signal
    ) =>
      apiStreamRequest(
        endpoint('test', [
          'sessions',
          id,
          'messages',
          'stream',
        ]),
        {
          body: {
            client_message_id: clientMessageId,
            text,
          },
          onProgress,
          signal,
        }
      ),

    explain: (sessionId, messageId, signal) =>
      request('test', {
        segments: [
          'sessions',
          sessionId,
          'messages',
          messageId,
          'explain',
        ],
        signal,
      }),

    reset: id =>
      request('test', {
        method: 'POST',
        segments: ['sessions', id, 'reset'],
      }),
  },
};

export default adminPlatformBrainApi;