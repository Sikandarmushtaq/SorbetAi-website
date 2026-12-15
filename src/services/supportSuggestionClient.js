import { apiRequest, DashboardApiError } from "./apiClient";

// All requests use the existing Axios transport and JWT refresh mechanism.
export function makeModuleApi(base) {
  const configured = () => Boolean(base?.trim());
  return {
    isConfigured: configured,
    async request({
      method = "GET",
      id,
      action,
      segments = [],
      query,
      body,
      signal,
    } = {}) {
      if (!configured())
        throw new DashboardApiError(
          "API endpoint is not configured.",
          "ENDPOINT_NOT_CONFIGURED",
        );
      const path = base.trim().replace(/\/$/, "");
      if (!/^\/(?!\/)/.test(path) || /[?#\\]/.test(path))
        throw new DashboardApiError("Invalid API path.", "INVALID_PATH");
      const suffix = [id, action, ...segments]
        .filter((v) => v !== undefined && v !== null && v !== "")
        .map((v) => encodeURIComponent(String(v)))
        .join("/");
      const params = new URLSearchParams();
      Object.entries(query || {}).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
      });
      return apiRequest(
        `${path}${suffix ? `/${suffix}` : ""}${params.size ? `?${params}` : ""}`,
        { method, body, signal, requireSuccess: true },
      );
    },
  };
}
export function recordsOf(data, key) {
  const rows = Array.isArray(data)
    ? data
    : (data?.items ?? data?.[key] ?? data?.results);
  if (!Array.isArray(rows))
    throw new Error("Unexpected list response. Please contact support.");
  return rows;
}
export function totalOf(data) {
  const value = data?.total ?? data?.pagination?.total ?? data?.total_count;
  return value != null && Number.isFinite(Number(value)) ? Number(value) : null;
}
export function detailOf(data, key) {
  const record = data?.[key] ?? data;
  if (!record || typeof record !== "object" || Array.isArray(record))
    throw new Error("Unexpected detail response.");
  return record;
}
