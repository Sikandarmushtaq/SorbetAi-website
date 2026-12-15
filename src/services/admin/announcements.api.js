import { apiRequest } from "../apiClient";
import { requiredApiPath } from "../apiConfig";

const base = () =>
  requiredApiPath(
    process.env.REACT_APP_API_ADMIN_ANNOUNCEMENTS_PATH,
    "REACT_APP_API_ADMIN_ANNOUNCEMENTS_PATH",
  );

export const announcementsApi = {
  publish: ({ title, message, url }) => {
    const payload = {
      title: String(title || "").trim(),
      message: String(message || "").trim(),
    };

    if (url?.trim()) {
      payload.url = url.trim();
    }

    return apiRequest(base(), {
      method: "POST",
      body: payload,
      expectedStatus: 201,
      requireSuccess: true,
    });
  },
};
