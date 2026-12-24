import { apiRequest } from "../apiClient";
import { requiredApiPath } from "../apiConfig";

const base = () =>
  requiredApiPath(
    process.env.REACT_APP_API_CHANNELS_PATH,
    "REACT_APP_API_CHANNELS_PATH",
  );
const id = (value) => {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      String(value),
    )
  )
    throw new Error("Invalid channel resource ID.");
  return encodeURIComponent(value);
};
const version = (value) => {
  if (!Number.isInteger(value) || value < 1)
    throw new Error("Refresh to obtain the current version.");
  return value;
};
const connection = (value) => `/connections/${id(value)}`;
const endpoint = (value) => `/endpoints/${id(value)}`;
function call(suffix = "", method = "GET", body, query, signal, workspaceId) {
  const params = new URLSearchParams();
  Object.entries(query || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "")
      params.set(key, String(value));
  });
  return apiRequest(
    `${base()}${suffix}${params.toString() ? `?${params}` : ""}`,
    { method, body, signal, requireSuccess: true, ...(workspaceId ? { headers: { "X-Workspace-Id": id(workspaceId) } } : {}) },
  );
}
export const getWhatsAppChannel = (data) =>
  data?.channels?.find((channel) => channel.channel_type === "whatsapp") ||
  null;
export const getActiveWhatsAppEndpoints = (channel) =>
  (channel?.endpoints || []).filter(
    (item) =>
      item.status === "active" &&
      (channel.connections || []).some(
        (conn) => conn.id === item.connection_id && conn.status === "connected",
      ),
  );
export const isWhatsAppConnected = (channel) =>
  getActiveWhatsAppEndpoints(channel).length > 0;

export const channelsApi = {
  isConfigured: () => Boolean(process.env.REACT_APP_API_CHANNELS_PATH),
  request: () => call(),
  summary: (signal, workspaceId) => call("", "GET", undefined, undefined, signal, workspaceId),
  connections: (query, signal) =>
    call("/connections", "GET", undefined, query, signal),
  connection: (value, signal) =>
    call(connection(value), "GET", undefined, undefined, signal),
  disconnectConnection: (value, expected, workspaceId) =>
    call(`${connection(value)}/disconnect`, "POST", {
      expected_version: version(expected),
      confirm: true,
    }, undefined, undefined, workspaceId),
  endpoints: (query, signal) =>
    call("/endpoints", "GET", undefined, query, signal),
  endpoint: (value, signal) =>
    call(endpoint(value), "GET", undefined, undefined, signal),
  update: (value, expected, changes, workspaceId) => {
    const body = { expected_version: version(expected) };
    for (const key of ["receive_enabled", "send_enabled"])
      if (typeof changes[key] === "boolean") body[key] = changes[key];
    if (Object.keys(body).length === 1)
      throw new Error("Select a send or receive setting.");
    return call(endpoint(value), "PATCH", body, undefined, undefined, workspaceId);
  },
  templates: (value, refresh = false, signal, workspaceId) =>
    call(`${endpoint(value)}/templates`, "GET", undefined, { refresh }, signal, workspaceId),
  ai: (value, expected, enabled, workspaceId) =>
    call(
      `${endpoint(value)}/ai/${enabled ? "activate" : "deactivate"}`,
      "POST",
      { expected_version: version(expected), confirm: true },
      undefined, undefined, workspaceId,
    ),
  disconnectEndpoint: (value, expected, workspaceId) =>
    call(`${endpoint(value)}/disconnect`, "POST", {
      expected_version: version(expected),
      confirm: true,
    }, undefined, undefined, workspaceId),
};