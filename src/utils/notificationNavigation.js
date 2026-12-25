const rules = [
  { pattern: /^message-templates\/([\w-]+)$/, route: id => "/dashboard/templates?id="+id },
  { pattern: /^campaigns\/([\w-]+)$/, route: id => "/dashboard/campaigns?id="+id },
  {
    pattern: /^change-requests\/([\w-]+)$/,

    route: (id) => `/dashboard/change-requests/${id}`,
  },

  {
    pattern: /^conversations\/([\w-]+)$/,

    route: (id) => `/dashboard/chats?conversation_id=${id}`,
  },

  {
    pattern: /^orders\/([\w-]+)$/,

    route: (id) => `/dashboard/orders?order_id=${id}`,
  },

  {
    pattern: /^appointments\/([\w-]+)$/,

    route: (id) => `/dashboard/appointments?appointment_id=${id}`,
  },

  {
    pattern: /^requests\/([\w-]+)$/,

    route: (id) => `/dashboard/requests/${id}`,
  },

  {
    pattern: /^knowledge\/([\w-]+)$/,

    route: (id) =>
      `/dashboard/brain?tab=what-ai-knows&knowledge_item_id=${id}#bb2-brain-knowledge-explorer`,
  },

  {
    pattern: /^assistant\/([\w-]+)$/,

    route: (id) =>
      `/dashboard/brain?tab=what-ai-knows&session_id=${id}#bb2-brain-assistant-panel`,
  },

  {
    pattern: /^ai-settings$/,

    route: () => "/dashboard/brain?tab=setup#ai-behaviour",
  },

  {
    pattern: /^channels\/([\w-]+)$/,

    route: (id) => `/dashboard/channels?endpoint_id=${id}`,
  },

  {
    pattern: /^channels$/,

    route: () => "/dashboard/channels",
  },

  {
    pattern: /^widgets\/([\w-]+)$/,

    route: (id) => `/dashboard/website-chat?widget_id=${id}`,
  },

  {
    pattern: /^announcements\/([\w-]+)$/,

    route: (id) => `/dashboard/announcements/${id}`,
  },
];

export function resolveNotificationGoto(goto) {
  if (typeof goto !== "string") {
    return "/dashboard/notifications";
  }

  for (const rule of rules) {
    const match = goto.match(rule.pattern);

    if (match) {
      return rule.route(match[1] ? encodeURIComponent(match[1]) : undefined);
    }
  }

  return "/dashboard/notifications";
}

export function safeAnnouncementUrl(value) {
  if (typeof value !== "string") {
    return "";
  }

  try {
    const url = new URL(value);

    if (!["http:", "https:"].includes(url.protocol)) {
      return "";
    }

    return url.href;
  } catch {
    return "";
  }
}