import { apiRequest, DashboardApiError } from "../apiClient";

// These are optional, backend-approved admin-only paths. Never fall back to a user workspace.
const paths = {
  overview: process.env.REACT_APP_API_ADMIN_BRAIN_OVERVIEW_PATH,
  setup: process.env.REACT_APP_API_ADMIN_BRAIN_SETUP_PATH,
  hours: process.env.REACT_APP_API_ADMIN_BRAIN_HOURS_PATH,
  behavior: process.env.REACT_APP_API_ADMIN_BRAIN_CONFIG_PATH,
  faqs: process.env.REACT_APP_API_ADMIN_BRAIN_FAQS_PATH,
  plans: process.env.REACT_APP_API_ADMIN_BRAIN_PLANS_PATH,
  documents: process.env.REACT_APP_API_ADMIN_BRAIN_DOCUMENTS_PATH,
  website: process.env.REACT_APP_API_ADMIN_BRAIN_WEBSITE_PATH,
  training: process.env.REACT_APP_API_ADMIN_BRAIN_TRAINING_PATH,
  test: process.env.REACT_APP_API_ADMIN_BRAIN_TEST_PATH,
  assistant: process.env.REACT_APP_API_ADMIN_BRAIN_ASSISTANT_PATH,
  channels: process.env.REACT_APP_API_ADMIN_BELLBEE_CHANNELS_PATH,
  conversations: process.env.REACT_APP_API_ADMIN_SUPPORT_INBOX_PATH,
  automation: process.env.REACT_APP_API_ADMIN_SUPPORT_AUTOMATION_PATH,
  usage: process.env.REACT_APP_API_ADMIN_BELLBEE_USAGE_PATH,
  avatar: process.env.REACT_APP_API_PROFILE_AVATAR_PATH,
  devices: process.env.REACT_APP_API_DEVICES_PATH,
  deletionRequests: process.env.REACT_APP_API_ADMIN_DELETION_REQUESTS_PATH,
};
const base = (key) =>
  String(paths[key] || "")
    .trim()
    .replace(/\/+$/, "");
const configured = (key) => {
  const path = base(key);
  const ownIdentity = key === "avatar" || key === "devices";
  return (
    /^\/api\/v1\/(admin|auth)\/[a-zA-Z0-9_/-]+$/.test(path) &&
    !path.includes("//") &&
    (path.startsWith("/api/v1/admin/") || ownIdentity)
  );
};
export const adminBusinessApi = {
  configured,
  request(key, { method = "GET", segments = [], body, query, signal } = {}) {
    if (!configured(key))
      throw new DashboardApiError(
        `Admin ${key} endpoint is not configured.`,
        "ENDPOINT_NOT_CONFIGURED",
      );
    const suffix = segments
      .map((s) => {
        const value = String(s ?? "");
        if (!value || value === "." || value === "..")
          throw new Error("Invalid resource identifier.");
        return encodeURIComponent(value);
      })
      .join("/");
    const params = new URLSearchParams(
      Object.entries(query || {}).filter(([, v]) => v != null && v !== ""),
    );
    const path =
      base(key) +
      (suffix ? `/${suffix}` : "") +
      (params.size ? `?${params}` : "");
    return apiRequest(path, {
      method,
      body,
      signal,
      ...(key === "deletionRequests" ? { requireSuccess: true } : {}),
    });
  },
};
