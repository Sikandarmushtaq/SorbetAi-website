import {
  apiRequest as coreRequest,
  apiStreamRequest as coreStream,
  DashboardApiError,
  clearStoredSession,
} from "../../apiClient";
// A missing deployment variable must not crash unrelated dashboard routes at import time.
export function requiredPlatformPath(value, name) {
  const path = String(value || "")
    .trim()
    .replace(/\/+$/, "");
  return /^\/api\/v1\/admin\/platform\/[a-zA-Z0-9_/-]+$/.test(path) &&
    !path.includes("//") &&
    !path.includes("..")
    ? path
    : `INVALID_PLATFORM_PATH:${name}`;
}
function assertPlatform(path) {
  const clean = String(path || "").split("?")[0];
  if (
    !/^\/api\/v1\/admin\/platform\/[a-zA-Z0-9_%/-]+$/.test(clean) ||
    clean.includes("//") ||
    clean.includes("..") ||
    /%2f|%5c|%2e/i.test(clean)
  ) {
    throw new DashboardApiError(
      "The platform API endpoint is not configured or is invalid.",
      "PLATFORM_ENDPOINT_INVALID",
    );
  }
}
export async function apiRequest(path, options = {}) {
  assertPlatform(path);
  const { headers, ...rest } = options;
  const safe = new Headers(headers || {});
  safe.delete("X-Workspace-Id");
  safe.delete("Authorization");
  try {
    return await coreRequest(path, { ...rest, headers: safe });
  } catch (error) {
    if (error?.code === "SUPERADMIN_403") clearStoredSession("SUPERADMIN_403");
    throw error;
  }
}
export async function apiStreamRequest(path, options) {
  assertPlatform(path);
  return coreStream(path, options);
}
const workspace = requiredPlatformPath(
  process.env.REACT_APP_API_ADMIN_PLATFORM_WORKSPACE_PATH,
  "REACT_APP_API_ADMIN_PLATFORM_WORKSPACE_PATH",
);
const profile = requiredPlatformPath(
  process.env.REACT_APP_API_ADMIN_PLATFORM_PROFILE_PATH,
  "REACT_APP_API_ADMIN_PLATFORM_PROFILE_PATH",
);
const resource = (path) => ({
  get: () => apiRequest(path),
  update: (body) => apiRequest(path, { method: "PATCH", body }),
});
export const platformApi = {
  workspace: resource(workspace),
  profile: resource(profile),
};
export const getPlatformWorkspace = platformApi.workspace.get;