import {
  apiRequest,
  requiredPlatformPath,
} from "../platformBrain/platform.api";
const widgets = requiredPlatformPath(
  process.env.REACT_APP_API_ADMIN_PLATFORM_WIDGETS_PATH,
  "widgets",
);
const channels = requiredPlatformPath(
  process.env.REACT_APP_API_ADMIN_PLATFORM_CHANNELS_PATH,
  "channels",
);
const conversations = requiredPlatformPath(
  process.env.REACT_APP_API_ADMIN_PLATFORM_CONVERSATIONS_PATH,
  "conversations",
);
const id = (value) => {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      String(value),
    )
  )
    throw new Error("Invalid resource ID.");
  return encodeURIComponent(value);
};
const ver = (value) => {
  if (!Number.isInteger(value) || value < 1)
    throw new Error("Refresh to obtain the current version.");
  return value;
};
const query = (params) => {
  const q = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== "" && v != null) q.set(k, String(v));
  });
  return q.size ? `?${q}` : "";
};
const call = (path, method = "GET", body, params, options = {}) =>
  apiRequest(path + query(params), {
    method,
    body,
    requireSuccess: true,
    ...options,
  });
const widget = (value) => `${widgets}/${id(value)}`;
const connection = (value) => `${channels}/connections/${id(value)}`;
const endpoint = (value) => `${channels}/endpoints/${id(value)}`;
const conversation = (value) => `${conversations}/${id(value)}`;
export const platformWidgets = {
  list: () => call(widgets),
  create: (body) => call(widgets, "POST", body),
  get: (value) => call(widget(value)),
  update: (value, version, body) =>
    call(widget(value), "PATCH", { ...body, expected_version: ver(version) }),
  embed: (value) => call(widget(value) + "/embed"),
  addDomain: (value, domain) =>
    call(widget(value) + "/domains", "POST", { domain }),
  removeDomain: (value, domain) =>
    call(widget(value) + "/domains/" + id(domain), "DELETE"),
  uploadIcon: (value, file) => {
    const body = new FormData();
    body.append("file", file);
    return call(widget(value) + "/icon", "POST", body);
  },
  removeIcon: (value) => call(widget(value) + "/icon", "DELETE"),
  rotate: (value) => call(widget(value) + "/rotate-key", "POST"),
  disconnect: (value, version) =>
    call(widget(value) + "/disconnect", "POST", {
      expected_version: ver(version),
    }),
};
export const platformChannels = {
  summary: () => call(channels),
  connections: (params) =>
    call(channels + "/connections", "GET", undefined, params),
  connection: (value) => call(connection(value)),
  disconnectConnection: (value, version) =>
    call(connection(value) + "/disconnect", "POST", {
      expected_version: ver(version),
      confirm: true,
    }),
  endpoints: (params) =>
    call(channels + "/endpoints", "GET", undefined, params),
  endpoint: (value) => call(endpoint(value)),
  templates: (value, refresh = false) =>
    call(endpoint(value) + "/templates", "GET", undefined, { refresh }),
  update: (value, version, body) =>
    call(endpoint(value), "PATCH", { ...body, expected_version: ver(version) }),
  ai: (value, version, enabled) =>
    call(
      endpoint(value) + "/ai/" + (enabled ? "activate" : "deactivate"),
      "POST",
      { expected_version: ver(version), confirm: true },
    ),
  disconnectEndpoint: (value, version) =>
    call(endpoint(value) + "/disconnect", "POST", {
      expected_version: ver(version),
      confirm: true,
    }),
};
// Platform onboarding is deliberately scoped to the configured admin channel base.
export function makePlatformOnboardingApi(type) {
  if (!["whatsapp", "messenger", "instagram"].includes(type))
    throw new Error("Unsupported onboarding channel.");
  const base = channels + "/" + type + "/onboarding/attempts";
  const route = (value) => base + "/" + id(value);
  const requireSocial = () => {
    if (type === "whatsapp") throw new Error("Asset selection is unavailable for WhatsApp.");
  };
  return {
    listActive: (cursor, signal) => call(base, "GET", undefined, { status: "active", limit: 25, cursor }, { signal }),
    create: (target) => call(base, "POST", target ? { kind: "reauthorize", target_connection_id: id(target) } : { kind: "new" }),
    get: (value, signal) => call(route(value), "GET", undefined, undefined, { signal }),
    complete: (value, nonce, payload) => {
      if (type === "instagram" || !nonce || !payload?.code) throw new Error("Invalid authorization completion.");
      const body = { nonce, code: payload.code };
      if (type === "whatsapp") {
        if (payload.account_hint) body.account_hint = payload.account_hint;
        if (payload.endpoint_hint) body.endpoint_hint = payload.endpoint_hint;
      }
      return call(route(value) + "/complete", "POST", body);
    },
    assets: (value, signal) => {
      requireSocial();
      return call(route(value) + "/assets", "GET", undefined, undefined, { signal });
    },
    select: (value, asset) => {
      requireSocial();
      if (!asset?.eligible || !asset.account_id || asset.account_id !== asset.endpoint_id)
        throw new Error("Choose an eligible account.");
      return call(route(value) + "/assets/select", "POST", { account_id: asset.account_id, endpoint_id: asset.endpoint_id });
    },
    retry: (value, pin) => {
      if (pin && (type !== "whatsapp" || !/^\d{6}$/.test(pin))) throw new Error("Enter a six-digit WhatsApp PIN.");
      return call(route(value) + "/retry", "POST", pin ? { pin } : undefined);
    },
    cancel: (value) => call(route(value) + "/cancel", "POST"),
  };
}
export const platformConversations = {
  assignees: () => call(conversations + "/assignees"),
  list: (params, signal) =>
    call(conversations, "GET", undefined, params, { signal }),
  get: (value, signal) =>
    call(conversation(value), "GET", undefined, undefined, { signal }),
  messages: (value, params, signal) =>
    call(conversation(value) + "/messages", "GET", undefined, params, {
      signal,
    }),
  send: (value, body) => call(conversation(value) + "/messages", "POST", body),
  undo: (value, message) => call(conversation(value) + "/messages/" + id(message) + "/undo", "POST"),
  editMessage: (value, message, text) => call(conversation(value) + "/messages/" + id(message), "PATCH", { text }),
  deleteMessageForEveryone: (value, message) => call(conversation(value) + "/messages/" + id(message), "DELETE", undefined, { scope: "everyone" }),
  messageRevisions: (value, message, signal) => call(conversation(value) + "/messages/" + id(message) + "/revisions", "GET", undefined, undefined, { signal }),
  deleteMessageForMe: (value, message) => call(conversation(value) + "/messages/" + id(message), "DELETE", undefined, { scope: "me" }),
  upload: (value, file, kind, signal, { voice = false, onUploadProgress } = {}) => {
    const body = new FormData();
    body.append("file", file);
    if (kind) body.append("kind", kind);
    if (voice) body.append("voice", "true");
    return call(conversation(value) + "/attachments", "POST", body, undefined, { signal, timeout: 60000, onUploadProgress });
  },
  download: (value, attachment, signal) =>
    call(conversation(value) + "/attachments/" + id(attachment) + "/download", "GET", undefined, undefined, { signal }),
  resend: (value, message, client_message_id) =>
    call(conversation(value) + "/messages/" + id(message) + "/resend", "POST", {
      client_message_id,
    }),
  control: (value, action, version) => {
    if (!["takeover", "accept", "return-to-ai"].includes(action))
      throw new Error("Invalid action.");
    return call(conversation(value) + "/" + action, "POST", {
      expected_control_version: ver(version),
    });
  },
  assign: (value, user_id) =>
    call(conversation(value) + "/assign", "POST", { user_id }),
  close: (value) => call(conversation(value) + "/close", "POST"),
  reopen: (value) => call(conversation(value) + "/reopen", "POST"),
  read: (value, through_seq) =>
    call(conversation(value) + "/read", "POST", { through_seq }),
  typing: (value, active) =>
    call(conversation(value) + "/typing", "POST", { active }),
  remove: (value) => call(conversation(value), "DELETE"),
  exportPdf: async (value) => {
    const blob = await call(
      conversation(value) + "/export",
      "GET",
      undefined,
      { format: "pdf" },
      { responseType: "blob", requireSuccess: false },
    );
    if (!(blob instanceof Blob) || (await blob.slice(0, 5).text()) !== "%PDF-")
      throw new Error("Invalid PDF response.");
    return blob;
  },
};