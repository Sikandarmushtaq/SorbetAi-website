import { apiRequest } from "./apiClient";
import { AUTH_PATHS, requiredApiPath } from "./apiConfig";

const paths = {
  avatar: process.env.REACT_APP_API_PROFILE_AVATAR_PATH,
  phoneRequest: process.env.REACT_APP_API_PHONE_CHANGE_REQUEST_PATH,
  phoneVerify: process.env.REACT_APP_API_PHONE_CHANGE_VERIFY_PATH,
  business: process.env.REACT_APP_API_BUSINESS_PROFILE_PATH,
  options: process.env.REACT_APP_API_PROFILE_OPTIONS_PATH,
  preferences: process.env.REACT_APP_API_PROFILE_NOTIFICATIONS_PATH,
  sessions: process.env.REACT_APP_API_DEVICES_PATH,
  deletion: process.env.REACT_APP_API_DELETE_ACCOUNT_PATH,
};
const path = (key) => requiredApiPath(paths[key], key);
const request = async (key, options = {}) =>
  apiRequest(path(key), { ...options, requireSuccess: true });
const patch = (key, body) => request(key, { method: "PATCH", body });
const post = (key, body) => request(key, { method: "POST", body });

export const canChangePassword = (user) =>
  user?.can_change_password === true &&
  String(user?.auth_provider || "").toLowerCase() !== "google" &&
  user?.has_password !== false;

export const identityApi = {
  saveName: (first_name, last_name) =>
    apiRequest(AUTH_PATHS.me, {
      method: "PATCH",
      body: { first_name, last_name },
      requireSuccess: true,
    }),
  changePassword: (current_password, new_password) =>
    apiRequest(AUTH_PATHS.changePassword, {
      method: "POST",
      body: { current_password, new_password },
      requireSuccess: true,
    }),
  uploadAvatar(file) {
    if (
      !file ||
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 3 * 1024 * 1024
    ) {
      throw new Error("Choose JPG, PNG or WebP, maximum 3 MB.");
    }
    const body = new FormData();
    body.append("file", file);
    return post("avatar", body);
  },
  removeAvatar: () => request("avatar", { method: "DELETE" }),
  requestPhone: (phone) => post("phoneRequest", { phone }),
  verifyPhone: (challenge_id, otp) =>
    post("phoneVerify", { challenge_id, otp }),
  getBusiness: () => request("business"),
  saveBusiness: (body) => patch("business", body),
  getOptions: () => request("options"),
  getPreferences: () => request("preferences"),
  savePreferences: (body) => {
    const payload = {
      orders: body?.orders,
      bookings: body?.bookings,
      messages: body?.messages,
    };
    if (!Object.values(payload).every((value) => typeof value === "boolean"))
      throw new Error("Invalid notification preferences.");
    return patch("preferences", payload);
  },
  getSessions: () => request("sessions"),
  revokeAll: () =>
    apiRequest(`${path("sessions")}/revoke-all`, {
      method: "DELETE",
      requireSuccess: true,
    }),
  getDeletion: () => request("deletion"),
  requestDeletion: ({ confirmation, email, reason }) =>
    request("deletion", {
      method: "POST",
      body: { confirmation, email, reason },
      expectedStatus: 202,
    }),
};

export const fieldError = (error, name) =>
  error?.errors?.find?.((item) => item.field === name)?.message || "";
export const errorText = (error) =>
  [
    error?.message,
    ...(Array.isArray(error?.errors)
      ? error.errors.map(
          (e) => `${e.field ? `${e.field}: ` : ""}${e.message || ""}`,
        )
      : []),
  ]
    .filter(Boolean)
    .join(" ") || "Request failed.";
