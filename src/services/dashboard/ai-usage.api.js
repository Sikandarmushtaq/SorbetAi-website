import { apiRequest } from "../apiClient";
import { requiredApiPath } from "../apiConfig";

// Workspace owner reports only. All responses are unwrapped by apiClient.
function read(segment, query = {}, signal) {
  const base = requiredApiPath(
    process.env.REACT_APP_API_AI_USAGE_PATH,
    "REACT_APP_API_AI_USAGE_PATH",
  );
  if (base !== "/api/v1/workspaces/current/ai-usage")
    throw new Error("Invalid owner AI Usage endpoint.");
  const params = new URLSearchParams(
    Object.entries(query).filter(([, v]) => v != null && v !== ""),
  );
  return apiRequest(
    `${base}/${segment}${params.toString() ? `?${params}` : ""}`,
    { signal, requireSuccess: true },
  );
}
export const aiUsageApi = {
  overview: (query, signal) => read("overview", query, signal),
  breakdown: (query, signal) => read("breakdown", query, signal),
  logs: (query, signal) => read("logs", query, signal),
  detail: (id, signal) => read(`logs/${encodeURIComponent(id)}`, {}, signal),
};
