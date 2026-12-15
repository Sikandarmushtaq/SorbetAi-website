import { apiRequest } from "../apiClient";
import { requiredApiPath } from "../apiConfig";

export const channelClaimsApi = {
  release: (claimId, reason) => {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        String(claimId),
      )
    )
      throw new Error("Invalid claim ID.");
    const text = String(reason || "").trim();
    if (text.length < 3 || text.length > 500)
      throw new Error("Reason must be 3–500 characters.");
    const path = requiredApiPath(
      process.env.REACT_APP_API_ADMIN_CHANNEL_ASSET_CLAIMS_PATH,
      "REACT_APP_API_ADMIN_CHANNEL_ASSET_CLAIMS_PATH",
    );
    return apiRequest(`${path}/${encodeURIComponent(claimId)}/release`, {
      method: "POST",
      body: { reason: text },
      requireSuccess: true,
    });
  },
};
