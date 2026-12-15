import { apiRequest } from "../apiClient";
import { requiredApiPath } from "../apiConfig";

// Platform reports never use a customer workspace endpoint or workspace header.
function read(segment, query = {}, signal) {
  const base = requiredApiPath(
    process.env.REACT_APP_API_ADMIN_AI_USAGE_PATH,
    "REACT_APP_API_ADMIN_AI_USAGE_PATH",
  );
  if (base !== "/api/v1/admin/ai-usage")
    throw new Error("Invalid superadmin AI Usage endpoint.");
  const params = new URLSearchParams(
    Object.entries(query).filter(([, v]) => v != null && v !== ""),
  );
  return apiRequest(
    `${base}/${segment}${params.toString() ? `?${params}` : ""}`,
    { signal, requireSuccess: true },
  );
}
export const adminAiUsageApi = {
  overview: (query, signal) => read("overview", query, signal),
  breakdown: (query, signal) => read("breakdown", query, signal),
  anomalies: (signal) => read("anomalies", {}, signal),
  logs: (query, signal) => read("logs", query, signal),
  detail: (id, signal) => read(`logs/${encodeURIComponent(id)}`, {}, signal),
  workspace: (id, query, signal) =>
    read(`workspaces/${encodeURIComponent(id)}`, query, signal),
};
