import { apiRequest } from "../apiClient";
import { requiredApiPath } from "../apiConfig";

const base = () =>
  requiredApiPath(
    process.env.REACT_APP_API_WHATSAPP_CONNECTION_PATH,
    "REACT_APP_API_WHATSAPP_CONNECTION_PATH",
  );
export const terminalAttempt = (status) =>
  [
    "completed",
    "failed",
    "expired",
    "cancelled",
    "reauthorization_required",
  ].includes(status);
export const activeAttempt = (status) =>
  [
    "created",
    "exchanging",
    "exchanged",
    "assets_validated",
    "claimed",
    "provisioning",
  ].includes(status);
function call(value, action = "", method = "GET", body, signal, query) {
  if (
    value != null &&
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      String(value),
    )
  )
    throw new Error("Invalid onboarding attempt ID.");
  const suffix = value ? `/${encodeURIComponent(value)}` : "";
  const params = new URLSearchParams();
  Object.entries(query || {}).forEach(([key, val]) => {
    if (val != null && val !== "") params.set(key, String(val));
  });
  return apiRequest(
    `${base()}/attempts${suffix}${action}${params.toString() ? `?${params}` : ""}`,
    { method, body, signal, requireSuccess: true },
  );
}
export const whatsappConnectionApi = {
  isConfigured: () =>
    Boolean(process.env.REACT_APP_API_WHATSAPP_CONNECTION_PATH),
  listActive: ({ limit = 25, cursor } = {}, signal) =>
    call(null, "", "GET", undefined, signal, {
      status: "active",
      limit,
      cursor,
    }),
  create: (kind = "new", target_connection_id = null) => {
    if (
      !["new", "reauthorize"].includes(kind) ||
      (kind === "reauthorize" && !target_connection_id)
    )
      throw new Error("Invalid onboarding kind.");
    return call(null, "", "POST", { kind, target_connection_id });
  },
  complete: (value, { nonce, code, account_hint, endpoint_hint }) => {
    if (!nonce || !code) throw new Error("Meta authorization is incomplete.");
    return call(value, "/complete", "POST", {
      nonce,
      code,
      ...(account_hint ? { account_hint } : {}),
      ...(endpoint_hint ? { endpoint_hint } : {}),
    });
  },
  get: (value, signal) => call(value, "", "GET", undefined, signal),
  retry: (value, pin) => {
    if (pin && !/^\d{6}$/.test(pin)) throw new Error("Enter a six-digit WhatsApp PIN.");
    return call(value, "/retry", "POST", pin ? { pin } : undefined);
  },
  cancel: (value) => call(value, "/cancel", "POST"),
};  