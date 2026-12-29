import axios from "axios";
import { bindWorkspace, workspaceFailure, resetWorkspace } from "./workspaceScope";

import {
  API_BASE_URL,
  API_ORIGIN,
  AUTH_PATHS,
  CURRENT_WORKSPACE_PATH,
  PUBLIC_AUTH_PATHS,
} from "./apiConfig";

// ngrok free endpoints may return a browser warning instead of JSON.
// This header is added only for ngrok hosts, not for other production origins.
const IS_NGROK_BACKEND = (() => {
  try {
    const host = new URL(API_ORIGIN).hostname.toLowerCase();

    return [".ngrok-free.app", ".ngrok.app", ".ngrok.io"].some((suffix) =>
      host.endsWith(suffix),
    );
  } catch {
    return false;
  }
})();

const ACCESS_TOKEN_KEYS = [
  "bellbee_access_token",
  "access_token",
  "accessToken",
];

const REFRESH_TOKEN_KEYS = [
  "bellbee_refresh_token",
  "refresh_token",
  "refreshToken",
];

/* ==========================================
   ENVIRONMENT RESOURCE PATHS
   ========================================== */

const RESOURCE_PATHS = {
  customers: process.env.REACT_APP_API_CUSTOMERS_PATH,
  chats: process.env.REACT_APP_API_CHATS_PATH,
  leads: process.env.REACT_APP_API_LEADS_PATH,
  requestTypes: process.env.REACT_APP_API_REQUEST_TYPES_PATH,
  templates: process.env.REACT_APP_API_TEMPLATES_PATH,
  campaigns: process.env.REACT_APP_API_CAMPAIGNS_PATH,
  suggestions: process.env.REACT_APP_API_SUGGESTIONS_PATH,
  notifications: process.env.REACT_APP_API_NOTIFICATIONS_PATH,
  automationSettings: process.env.REACT_APP_API_AUTOMATION_SETTINGS_PATH,
  channels: process.env.REACT_APP_API_CHANNELS_PATH,
  freePlanStatus: process.env.REACT_APP_API_FREE_PLAN_STATUS_PATH,
  freePlanActivate: process.env.REACT_APP_API_FREE_PLAN_ACTIVATE_PATH,
  testAi: process.env.REACT_APP_API_TEST_AI_PATH,
  profile: process.env.REACT_APP_API_PROFILE_PATH,
  businessAddress: process.env.REACT_APP_API_BUSINESS_ADDRESS_PATH,
  orders: process.env.REACT_APP_API_ORDERS_PATH,
  appointments: process.env.REACT_APP_API_APPOINTMENTS_PATH,
  products: process.env.REACT_APP_API_PRODUCTS_PATH,
  services: process.env.REACT_APP_API_SERVICES_PATH,
  supportTickets: process.env.REACT_APP_API_SUPPORT_TICKETS_PATH,
  dashboardOverview: process.env.REACT_APP_API_DASHBOARD_OVERVIEW_PATH,
  onboarding: process.env.REACT_APP_API_ONBOARDING_PATH,
  referrals: process.env.REACT_APP_API_REFERRALS_PATH,
  billing: process.env.REACT_APP_API_BILLING_PATH,
  billingReports: process.env.REACT_APP_API_BILLING_REPORTS_PATH,
  plans: process.env.REACT_APP_API_PLANS_PATH,
  paymentCollection: process.env.REACT_APP_API_PAYMENT_COLLECTION_PATH,
  whatsappConnection: process.env.REACT_APP_API_WHATSAPP_CONNECTION_PATH,
  websiteChat: process.env.REACT_APP_API_WEBSITE_CHAT_PATH,
  socialConnections: process.env.REACT_APP_API_SOCIAL_CONNECTIONS_PATH,
  businessProfile: process.env.REACT_APP_API_BUSINESS_PROFILE_PATH,
  profileNotifications: process.env.REACT_APP_API_PROFILE_NOTIFICATIONS_PATH,
  devices: process.env.REACT_APP_API_DEVICES_PATH,
  deleteAccount: process.env.REACT_APP_API_DELETE_ACCOUNT_PATH,
  brainOverview: process.env.REACT_APP_API_BRAIN_OVERVIEW_PATH,
  brainSetup: process.env.REACT_APP_API_BRAIN_SETUP_PATH,
  businessHours: process.env.REACT_APP_API_BUSINESS_HOURS_PATH,
  bookingRules: process.env.REACT_APP_API_BOOKING_RULES_PATH,
  closedDates: process.env.REACT_APP_API_CLOSED_DATES_PATH,
  staff: process.env.REACT_APP_API_STAFF_PATH,
  locations: process.env.REACT_APP_API_LOCATIONS_PATH,
  knowledge: process.env.REACT_APP_API_KNOWLEDGE_PATH,
  brainAssistant: process.env.REACT_APP_API_BRAIN_ASSISTANT_PATH,
  analytics: process.env.REACT_APP_API_ANALYTICS_PATH,
};

/* ==========================================
   CUSTOM API ERROR
   ========================================== */

export class DashboardApiError extends Error {
  constructor(
    message,
    code = "DASHBOARD_API_ERROR",
    status = 0,
    endpoint = "",
    errors = null,
    data = null,
  ) {
    super(message);

    this.name = "DashboardApiError";
    this.code = code;
    this.status = status;
    this.endpoint = endpoint;
    this.errors = errors;
    this.data = data;
  }
}

/* ==========================================
   CENTRAL AXIOS INSTANCE
   ========================================== */

// One Axios transport for auth, dashboard resources and uploads.
// We manage 401 refresh here rather than in a response interceptor
// to preserve token locking.

const http = axios.create({
  baseURL: API_ORIGIN,
  validateStatus: () => true,
});

let refreshPromise = null;

// Bound authentication requests and cross-tab refresh lock waits.
// Do not change the timeout for document uploads or AI streaming.
const AUTH_REQUEST_TIMEOUT_MS = 15000;
const REFRESH_LOCK_WAIT_MS = 15000;

/* ==========================================
   TOKEN STORAGE
   ========================================== */

function getStorage() {
  return typeof window !== "undefined" ? window.localStorage : null;
}

export function getStoredToken(type = "access") {
  const storage = getStorage();

  if (!storage) return "";

  const keys = type === "refresh" ? REFRESH_TOKEN_KEYS : ACCESS_TOKEN_KEYS;

  for (const key of keys) {
    const value = storage.getItem(key);

    if (value) return value;
  }

  return "";
}

export function storeSessionTokens(tokens, { rotated = false } = {}) {
  const storage = getStorage();

  if (!storage) {
    throw new DashboardApiError(
      "Browser storage is unavailable.",
      "STORAGE_UNAVAILABLE",
    );
  }

  if (!tokens?.access_token || !tokens?.refresh_token) {
    throw new DashboardApiError(
      "The authentication response did not include both tokens.",
      "TOKENS_MISSING",
    );
  }

  if (!rotated) resetWorkspace();
  storage.setItem("bellbee_access_token", tokens.access_token);

  storage.setItem("bellbee_refresh_token", tokens.refresh_token);

  [...ACCESS_TOKEN_KEYS.slice(1), ...REFRESH_TOKEN_KEYS.slice(1)].forEach(
    (key) => storage.removeItem(key),
  );

  window.dispatchEvent(
    new CustomEvent("bellbee:session-updated", {
      detail: { rotated },
    }),
  );
}

export function clearStoredSession(reason = "") {
  resetWorkspace();
  const storage = getStorage();

  if (!storage) return;

  [...ACCESS_TOKEN_KEYS, ...REFRESH_TOKEN_KEYS].forEach((key) =>
    storage.removeItem(key),
  );

  storage.removeItem("bellbee_user");
  storage.removeItem("bellbee_google_profile");
  storage.removeItem("bellbee_pending_verification_email");

  window.dispatchEvent(
    new CustomEvent("bellbee:session-updated", {
      detail: { reason },
    }),
  );
}

export function isSessionStorageKey(key) {
  return (
    key === null ||
    ACCESS_TOKEN_KEYS.includes(key) ||
    REFRESH_TOKEN_KEYS.includes(key)
  );
}

/* ==========================================
   JWT UTILITIES
   ========================================== */

export function readJwtPayload(token) {
  try {
    const encoded = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");

    return JSON.parse(atob(encoded));
  } catch {
    return null;
  }
}

export function accessTokenExpiry(token) {
  const expiry = readJwtPayload(token)?.exp;

  return Number.isFinite(expiry) ? expiry * 1000 : null;
}

export function hasAccessToken() {
  return Boolean(getStoredToken("access"));
}

/* ==========================================
   ACCOUNT RESTRICTIONS
   ========================================== */

function isAccountRestrictionCode(code) {
  return [
    "AUTH_403_INACTIVE",
    "AUTH_403_SUSPENDED",
    "AUTH_403_UNVERIFIED",
  ].includes(code);
}

function isPublicAuthEndpoint(path) {
  return PUBLIC_AUTH_PATHS.has(path);
}

/* ==========================================
   RESPONSE PARSING
   ========================================== */

function readResponse(response) {
  const value = response.data;

  if (value === undefined || value === null || value === "") {
    return {};
  }

  if (typeof value !== "string") {
    return value;
  }

  try {
    return JSON.parse(value);
  } catch {
    return { message: value };
  }
}

/* ==========================================
   API LOGGING — DISABLED FOR PRIVACY
   ========================================== */

// Do not print request URLs, backend messages,
// or error objects to the browser console.

/*
function logResponse({
  endpoint,
  method,
  response,
  payload,
}) {
  const details = {
    method,
    endpoint,
    status: response.status,
    success:
      response.status >= 200 &&
      response.status < 300 &&
      payload?.success !== false,
    code: payload?.code || 'UNKNOWN',
    message: payload?.message || '',
  };

  if (details.success) {
    console.info('[Bellbee API]', details);
  } else {
    console.error('[Bellbee API]', details);
  }
}

function logNetworkError(endpoint, method, error) {
  console.error('[Bellbee API]', {
    method,
    endpoint,
    status: 0,
    success: false,
    code: 'NETWORK_ERROR',
    message: error?.message || 'Network request failed.',
  });
}
*/

/* ==========================================
   STANDARD BACKEND RESPONSE ENVELOPE
   ========================================== */

function unwrapResponse(payload, status, endpoint) {
  if (payload && typeof payload === "object" && payload.success === false) {
    throw new DashboardApiError(
      payload.message || "The request could not be completed.",
      payload.code || "REQUEST_FAILED",
      status,
      endpoint,
      payload?.errors,
      payload?.data,
    );
  }

  return payload && typeof payload === "object" && "data" in payload
    ? payload.data
    : payload;
}

/* ==========================================
   REFRESH TOKEN MANAGEMENT
   ========================================== */

async function refreshSessionToken(rejectedAccessToken = "") {
  const currentAccessToken = getStoredToken("access");

  if (
    currentAccessToken &&
    rejectedAccessToken &&
    currentAccessToken !== rejectedAccessToken
  ) {
    return currentAccessToken;
  }

  if (refreshPromise) {
    return refreshPromise;
  }

  const refreshToken = getStoredToken("refresh");

  if (!refreshToken) {
    return "";
  }

  const rotate = async () => {
    // Another tab may have rotated or cleared
    // the session while we waited.

    if (getStoredToken("refresh") !== refreshToken) {
      return getStoredToken("access");
    }

    const endpoint = AUTH_PATHS.refresh;

    const data = await performRequest(
      endpoint,
      {
        method: "POST",
        body: {
          refresh_token: refreshToken,
        },
      },
      "",
      false,
    ).catch((error) => {
      if (error.status !== 401) {
        throw error;
      }

      if (getStoredToken("refresh") === refreshToken) {
        clearStoredSession(
          error.code === "REFRESH_TOKEN_INVALID" ? error.code : "",
        );
      }

      return null;
    });

    if (!data || getStoredToken("refresh") !== refreshToken) {
      return getStoredToken("access");
    }

    storeSessionTokens(data, {
      rotated: true,
    });

    return data.access_token;
  };

  // The backend treats reuse of a rotated token
  // as session revocation.

  const locks = typeof navigator !== "undefined" ? navigator.locks : null;

  const rotateWithLock = async () => {
    if (!locks) return rotate();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REFRESH_LOCK_WAIT_MS);

    try {
      return await locks.request(
        "bellbee:refresh-session",
        { signal: controller.signal },
        async () => {
          clearTimeout(timer);
          return rotate();
        },
      );
    } catch (error) {
      if (controller.signal.aborted && error?.name === "AbortError") {
        throw new DashboardApiError(
          "Session refresh is busy in another tab. Please try again.",
          "SESSION_REFRESH_TIMEOUT",
          0,
          AUTH_PATHS.refresh,
        );
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };

  refreshPromise = rotateWithLock().finally(() => {
    refreshPromise = null;
  });

  return refreshPromise;
}

/* ==========================================
   CENTRAL AXIOS REQUEST HANDLER
   ========================================== */

async function performRequest(path, options, tokenOverride, hasRetried) {
  if (options.signal?.aborted) throw new DashboardApiError("Request cancelled.", "REQUEST_CANCELLED");
  if (
    typeof path !== "string" ||
    !/^\/(?!\/)/.test(path) ||
    path.includes("\\")
  ) {
    throw new DashboardApiError("Invalid API endpoint.", "ENDPOINT_INVALID");
  }

  const endpoint = path;

  const method = String(options.method || "GET").toUpperCase();

  const headers = new Headers(options.headers || {});

  const usesCustomAuthorization = headers.has("Authorization");

  headers.set(
    "Accept",
    options.csv ? "text/csv, application/json" : "application/json",
  );

  if (IS_NGROK_BACKEND) {
    headers.set("ngrok-skip-browser-warning", "true");
  }

  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;

  if (options.body !== undefined && !isFormData) {
    headers.set("Content-Type", "application/json");
  }

  const token = tokenOverride || getStoredToken("access");

  if (
    token &&
    !headers.has("Authorization") &&
    !isPublicAuthEndpoint(endpoint)
  ) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response;
  let payload;

  try {
    // Axios serializes object bodies as JSON.
    // FormData retains its browser-generated
    // multipart boundary.

    response = await http.request({
      ...options,

      ...(Object.values(AUTH_PATHS).includes(endpoint.split("?")[0])
        ? { timeout: AUTH_REQUEST_TIMEOUT_MS }
        : {}),

      url: endpoint,

      method,

      headers: Object.fromEntries(headers.entries()),

      data: options.body,

      transformResponse: [(data) => data],
    });

    if (options.signal?.aborted) throw new DashboardApiError("Request cancelled.", "REQUEST_CANCELLED");
    payload = readResponse(response);

    // logResponse({
    //   endpoint,
    //   method,
    //   response,
    //   payload,
    // });
  } catch (error) {
    // logNetworkError(endpoint, method, error);

    throw new DashboardApiError(
      error?.code === "ECONNABORTED" || error?.code === "ETIMEDOUT"
        ? "The server took too long to respond. Please try again."
        : error?.message || "Unable to connect to the backend.",
      error?.code === "ECONNABORTED" || error?.code === "ETIMEDOUT"
        ? "REQUEST_TIMEOUT"
        : "NETWORK_ERROR",
      0,
      endpoint,
    );
  }

  /* ==========================================
     REAUTHENTICATION REQUIRED
     ========================================== */

  if (response.status === 401 && payload?.code === "AUTH_401_REAUTH_REQUIRED") {
    throw new DashboardApiError(
      payload.message || "Please sign in again before continuing.",
      payload.code,
      401,
      endpoint,
      payload.errors,
    );
  }

  /* ==========================================
     ACCOUNT RESTRICTION HANDLING
     ========================================== */

  // Only clear the currently authenticated account
  // for documented restriction codes.
  //
  // An admin's failed target mutation or public login
  // attempt must not log out another session.

  if (
    response.status === 403 &&
    payload?.code === "PHONE_403_VERIFICATION_REQUIRED" &&
    !isPublicAuthEndpoint(endpoint) &&
    !usesCustomAuthorization &&
    token &&
    getStoredToken("access") === token &&
    typeof window !== "undefined"
  ) {
    // Mandatory owner phone verification: redirect to verify screen without logging out.
    window.dispatchEvent(
      new CustomEvent("bellbee:phone-verification-required", {
        detail: { message: payload?.message || "" },
      }),
    );
  }

  if (
    response.status === 403 &&
    isAccountRestrictionCode(payload?.code) &&
    !isPublicAuthEndpoint(endpoint) &&
    !usesCustomAuthorization &&
    token &&
    getStoredToken("access") === token
  ) {
    clearStoredSession(payload.code);
  }

  /* ==========================================
     REVOKED SESSION HANDLING
     ========================================== */

  const revoked =
    response.status === 401 &&
    !isPublicAuthEndpoint(endpoint) &&
    [
      "AUTH_401_SESSION_REVOKED",
      "SESSION_REVOKED",
      "AUTH_401_INVALID",
    ].includes(payload?.code);

  if (revoked && !options.preserveSessionOnFailure) {
    clearStoredSession();
  }

  /* ==========================================
     AUTOMATIC ACCESS TOKEN REFRESH
     ========================================== */

  if (
    response.status === 401 &&
    !revoked &&
    !options.preserveSessionOnFailure &&
    !isPublicAuthEndpoint(endpoint) &&
    !usesCustomAuthorization
  ) {
    const newAccessToken = hasRetried ? "" : await refreshSessionToken(token);
    if (options.signal?.aborted) throw new DashboardApiError("Request cancelled.", "REQUEST_CANCELLED");

    if (newAccessToken) {
      return performRequest(path, options, newAccessToken, true);
    }

    if (token && getStoredToken("access") === token) {
      clearStoredSession();
    }
  }

  /* ==========================================
     HTTP ERROR HANDLING
     ========================================== */

  if (response.status < 200 || response.status >= 300) {
    const error = new DashboardApiError(
      payload?.message || `Request failed (${response.status}).`,
      payload?.code || "HTTP_ERROR",
      response.status,
      endpoint,
      payload?.errors,
      payload?.data,
    );
    const retry = response.headers?.['retry-after'];
    if (retry != null) {
      const seconds = /^\d+$/.test(String(retry)) ? Number(retry) : Math.ceil((Date.parse(retry) - Date.now()) / 1000);
      if (Number.isFinite(seconds)) error.retryAfter = Math.max(0, seconds);
    }
    throw error;
  }

  /* ==========================================
     EXPECTED STATUS VALIDATION
     ========================================== */

  if (options.expectedStatus && response.status !== options.expectedStatus) {
    throw new DashboardApiError(
      "The server did not confirm the expected response.",
      "UNEXPECTED_RESPONSE",
      response.status,
      endpoint,
    );
  }

  /* ==========================================
     AUTHENTICATED CSV EXPORT
     Products, Services and Orders
     ========================================== */

  if (options.csv && response.status >= 200 && response.status < 300) {
    const contentType = String(
      response.headers?.["content-type"] || "",
    ).toLowerCase();

    if (
      !contentType.includes("text/csv") ||
      typeof response.data !== "string"
    ) {
      throw new DashboardApiError(
        "The server did not return a CSV file.",
        "CSV_INVALID",
        response.status,
        endpoint,
      );
    }

    return response.data;
  }

  /* ==========================================
     BACKEND SUCCESS CONFIRMATION
     ========================================== */

  // Explicit failure envelopes are handled by unwrapResponse below so their
  // original backend message, code and field errors are preserved.
  if (options.requireSuccess && payload?.success !== true && payload?.success !== false) {
    throw new DashboardApiError(
      "The server did not confirm success.",
      "SUCCESS_NOT_CONFIRMED",
      response.status,
      endpoint,
    );
  }

  return unwrapResponse(payload, response.status, endpoint);
}

/* ==========================================
   PUBLIC API REQUEST FUNCTION
   ========================================== */

export async function apiRequest(path, options = {}) {
  if (!path) {
    throw new DashboardApiError(
      "An API endpoint is required.",
      "ENDPOINT_REQUIRED",
    );
  }

  const bound = bindWorkspace(path, options);
  try {
    const result = await performRequest(path, bound.options, "", false);
    if (bound.options.signal?.aborted) throw new DashboardApiError("Request cancelled.", "REQUEST_CANCELLED");
    return result;
  } catch (error) {
    if (bound.id && !bound.options.signal?.aborted) workspaceFailure(error.code, bound.id);
    throw error;
  } finally { bound.release(); }
}

/* ==========================================
   AI STREAMING API REQUEST
   ========================================== */

/**
 * Browser SSE-over-POST using the same Axios instance
 * and JWT refresh as apiRequest().
 *
 * EventSource cannot send the Bearer token or JSON
 * POST body.
 *
 * The only published assistant text is the validated
 * terminal "reply" event.
 *
 * Progress is metadata, never partial AI content.
 */

export async function apiStreamRequest(path, options = {}) {
  const bound = bindWorkspace(path, options);
  try {
    const result = await streamRequest(path, bound.options);
    if (bound.options.signal?.aborted) throw new DashboardApiError("Request cancelled.", "REQUEST_CANCELLED");
    return result;
  } catch (error) {
    if (bound.id && !bound.options.signal?.aborted) workspaceFailure(error.code, bound.id);
    throw error;
  } finally { bound.release(); }
}
async function streamRequest(
  path,
  { body, onProgress, signal, headers } = {},
) {
  if (!path) {
    throw new DashboardApiError(
      "An API endpoint is required.",
      "ENDPOINT_REQUIRED",
    );
  }

  if (
    typeof path !== "string" ||
    !/^\/(?!\/)/.test(path) ||
    path.includes("\\")
  ) {
    throw new DashboardApiError("Invalid API endpoint.", "ENDPOINT_INVALID");
  }

  const endpoint = path;

  const payload = JSON.stringify(body || {});

  const requestOnce = async (token, retried = false) => {
    if (signal?.aborted) throw new DashboardApiError("Request cancelled.", "REQUEST_CANCELLED");
    let offset = 0;
    let buffer = "";
    let terminal = null;

    /* Parse individual SSE events */

    const processEvent = (raw) => {
      if (signal?.aborted) return;
      let eventName = "message";

      const dataLines = [];

      for (const line of raw.split(/\r?\n/)) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        }

        if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }

      if (!dataLines.length) {
        return;
      }

      let value;

      try {
        value = JSON.parse(dataLines.join("\n"));
      } catch {
        return;
      }

      if (eventName === "reply" || eventName === "error") {
        terminal = {
          event: eventName,
          data: value,
        };
      } else if (!terminal && typeof onProgress === "function") {
        onProgress(eventName, value);
      }
    };

    /* Parse incoming stream chunks */

    const ingest = (additional) => {
      if (!additional || terminal) {
        return;
      }

      buffer += additional;

      let match;

      while ((match = /\r?\n\r?\n/.exec(buffer)) !== null) {
        const raw = buffer.slice(0, match.index);

        buffer = buffer.slice(match.index + match[0].length);

        processEvent(raw);

        if (terminal) {
          break;
        }
      }
    };

    /* Process only new downloaded characters */

    const onDownloadProgress = ({ event }) => {
      const target = event?.currentTarget || event?.target;

      let snapshot;

      try {
        snapshot = target?.responseText;
      } catch {
        return;
      }

      if (typeof snapshot !== "string" || snapshot.length <= offset) {
        return;
      }

      const delta = snapshot.slice(offset);

      offset = snapshot.length;

      ingest(delta);
    };

    let response;

    try {
      response = await http.request({
        url: endpoint,

        method: "POST",

        data: payload,

        responseType: "text",

        transformResponse: [(value) => value],

        headers: {
          ...Object.fromEntries(new Headers(headers || {}).entries()),
          Accept: "text/event-stream, application/json",

          "Content-Type": "application/json",

          ...(IS_NGROK_BACKEND
            ? {
                "ngrok-skip-browser-warning": "true",
              }
            : {}),

          ...(token
            ? {
                Authorization: `Bearer ${token}`,
              }
            : {}),
        },

        timeout: 120000,

        signal,

        onDownloadProgress,
      });
    } catch (failure) {
      if (signal?.aborted) {
        throw failure;
      }

      throw new DashboardApiError(
        failure?.message || "Streaming connection failed.",
        "STREAM_INTERRUPTED",
        0,
        endpoint,
      );
    }

    if (signal?.aborted) throw new DashboardApiError("Request cancelled.", "REQUEST_CANCELLED");
    // Axios may deliver the last chunk only
    // at request completion.

    const raw = typeof response.data === "string" ? response.data : "";

    if (raw.length > offset) {
      ingest(raw.slice(offset));
    }

    if (!terminal && buffer.trim()) {
      processEvent(buffer.trim());
    }

    let json = {};

    const contentType = String(response.headers?.["content-type"] || "");

    if (
      contentType.includes("json") ||
      (raw.trim().startsWith("{") && !terminal)
    ) {
      try {
        json = JSON.parse(raw);
      } catch {
        json = {};
      }
    }

    /* Account restrictions */

    if (
      response.status === 403 &&
      json?.code === "PHONE_403_VERIFICATION_REQUIRED" &&
      token &&
      getStoredToken("access") === token &&
      typeof window !== "undefined"
    ) {
      window.dispatchEvent(
        new CustomEvent("bellbee:phone-verification-required", {
          detail: { message: json?.message || "" },
        }),
      );
    }

    if (
      response.status === 403 &&
      isAccountRestrictionCode(json?.code) &&
      token &&
      getStoredToken("access") === token
    ) {
      clearStoredSession(json.code);
    }

    /* Session refresh */

    if (response.status === 401) {
      if (json?.code === "AUTH_401_SESSION_REVOKED") {
        if (getStoredToken("access") === token) {
          clearStoredSession();
        }
      } else if (!retried) {
        const refreshed = await refreshSessionToken(token);
        if (signal?.aborted) throw new DashboardApiError("Request cancelled.", "REQUEST_CANCELLED");

        if (refreshed) {
          return requestOnce(refreshed, true);
        }

        if (token && getStoredToken("access") === token) {
          clearStoredSession();
        }
      }
    }

    /* HTTP failure */

    if (response.status < 200 || response.status >= 300) {
      throw new DashboardApiError(
        json?.message || `Streaming request failed (${response.status}).`,
        json?.code || "HTTP_ERROR",
        response.status,
        endpoint,
        json?.errors,
      );
    }

    // The backend specifies a 202 JSON processing response.
    // Retry with the same client_message_id and text.

    if (response.status === 202) {
      return null;
    }

    /* Terminal stream error */

    if (terminal?.event === "error") {
      if (
        isAccountRestrictionCode(terminal.data?.code) &&
        token &&
        getStoredToken("access") === token
      ) {
        clearStoredSession(terminal.data.code);
      }

      throw new DashboardApiError(
        terminal.data?.message || "The AI could not finish its response.",
        terminal.data?.code || "STREAM_ERROR",
        terminal.data?.http_status || 0,
        endpoint,
      );
    }

    /* Confirmed AI reply */

    if (terminal?.event === "reply") {
      return terminal.data;
    }

    // Older backend deployments may return
    // normal JSON for this endpoint.

    if (json && (json.data?.reply || json.reply)) {
      return unwrapResponse(json, response.status, endpoint);
    }

    throw new DashboardApiError(
      "The stream ended before a confirmed reply. Retry the same message safely.",
      "STREAM_INTERRUPTED",
      response.status,
      endpoint,
    );
  };

  let token = getStoredToken("access");

  // As with REST requests, let the backend decide whether the token expired.
  if (!token && getStoredToken("refresh")) {
    token = (await refreshSessionToken(token)) || token;
  }

  return requestOnce(token);
}

/* ==========================================
   RESOURCE ENDPOINT UTILITIES
   ========================================== */

export function getResourcePath(resource) {
  return RESOURCE_PATHS[resource] || "";
}

export function isResourceConfigured(resource) {
  return Boolean(getResourcePath(resource));
}

/* ==========================================
   RESOURCE API REQUESTS

   Supports:
   - GET /resource
   - POST /resource
   - GET /resource/{id}
   - PATCH /resource/{id}
   - DELETE /resource/{id}
   - POST /resource/import
   - GET /resource/export
   - GET /resource/availability
   ========================================== */

export async function resourceRequest(resource, options = {}) {
  const basePath = getResourcePath(resource);

  if (!basePath) {
    throw new DashboardApiError(
      `The ${resource} API endpoint is not configured. Add its exact backend path to the environment file.`,
      "ENDPOINT_NOT_CONFIGURED",
    );
  }

  const {
    method = "GET",
    id,
    action,
    query,
    body,
    headers,
    ...requestOptions
  } = options;

  const suffix = [id, action]
    .filter((part) => part !== undefined && part !== null && part !== "")
    .map((part) => encodeURIComponent(String(part)))
    .join("/");

  const url = new URL(
    `${basePath.replace(/\/$/, "")}${suffix ? `/${suffix}` : ""}`,
    `${API_ORIGIN}/`,
  );

  if (query) {
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    });
  }

  return apiRequest(`${url.pathname}${url.search}`, {
    ...requestOptions,
    method,
    body,
    headers,
  });
}

/* ==========================================
   RESOURCE SERVICE FACTORY
   ========================================== */

export function createResourceApi(resource) {
  return {
    resource,

    isConfigured: () => isResourceConfigured(resource),

    request: (options = {}) => resourceRequest(resource, options),
  };
}

/* ==========================================
   EXPORTED ACCESS TOKEN REFRESH
   ========================================== */

export async function refreshAccessToken() {
  return refreshSessionToken();
}

/* ==========================================
   AUTHENTICATED CURRENT USER
   ========================================== */

export async function getCurrentUser() {
  if (!hasAccessToken() && !getStoredToken("refresh")) {
    return null;
  }

  const accessToken = getStoredToken("access");

  // A browser clock can be ahead of the backend. Do not rotate a token
  // solely because local time says it is expired. /auth/me verifies it;
  // the existing 401 handler refreshes and retries at most once.
  if (!accessToken) {
    const refreshed = await refreshSessionToken(accessToken);

    if (!refreshed) {
      if (accessToken && getStoredToken("access") === accessToken) {
        clearStoredSession();
      }

      return null;
    }
  }

  const response = await apiRequest(AUTH_PATHS.me);

  const user = response?.user ?? response;

  if (!user?.id) {
    throw new DashboardApiError(
      "The backend did not return a valid user profile.",
      "USER_MISSING",
    );
  }

  return user;
}

/* ==========================================
   CURRENT WORKSPACE
   ========================================== */

export async function getCurrentWorkspace() {
  return apiRequest(CURRENT_WORKSPACE_PATH);
}

/* ==========================================
   AUTHENTICATED LOGOUT
   ========================================== */

// API v0.7: logout requires a Bearer ACCESS token
// and no body.
//
// Keep credentials until the backend confirms
// HTTP 200 + success:true.

let pendingLogout = null;

export async function logoutSession() {
  if (pendingLogout) {
    return pendingLogout;
  }

  pendingLogout = (async () => {
    let token = getStoredToken("access");

    const refreshToken = getStoredToken("refresh");

    if (!token && !refreshToken) {
      clearStoredSession();
      return;
    }

    const expiry = accessTokenExpiry(token);

    if (!token || (expiry !== null && expiry <= Date.now())) {
      token = await refreshSessionToken(token);

      if (!token) {
        throw new DashboardApiError(
          "Session could not be refreshed. Please try again.",
          "LOGOUT_REFRESH_FAILED",
        );
      }
    }

    await apiRequest(AUTH_PATHS.logout, {
      method: "POST",

      expectedStatus: 200,

      requireSuccess: true,

      preserveSessionOnFailure: true,
    });

    clearStoredSession();
  })();

  try {
    await pendingLogout;
  } finally {
    pendingLogout = null;
  }
}

/* ==========================================
   API BASE URL
   ========================================== */

export function getApiBaseUrl() {
  return API_BASE_URL;
}