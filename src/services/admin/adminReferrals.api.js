import { apiRequest } from "../apiClient";
import { requiredApiPath } from "../apiConfig";

// Platform superadmin only. Never attach a workspace header.
function read(segment, query = {}, signal) {
  const base = requiredApiPath(
    process.env.REACT_APP_API_ADMIN_REFERRALS_PATH,
    "REACT_APP_API_ADMIN_REFERRALS_PATH",
  );
  if (base !== "/api/v1/admin/referrals")
    throw new Error("Invalid admin referral endpoint.");
  const params = new URLSearchParams(
    Object.entries(query).filter(([, value]) => value != null && value !== ""),
  );
  return apiRequest(
    `${base}/${segment}${params.toString() ? `?${params}` : ""}`,
    { signal },
  );
}
export const adminReferralsApi = {
  summary: (signal) => read("summary", {}, signal),
  signups: (query, signal) => read("signups", query, signal),
};
