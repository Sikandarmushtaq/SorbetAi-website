import axios from "axios";

const base = String(
  process.env.REACT_APP_API_BASE_URL || process.env.REACT_APP_API_URL || "",
)
  .trim()
  .replace(/\/+$/, "");

const path = String(process.env.REACT_APP_API_WEBCHAT_PUBLIC_PATH || "")
  .trim()
  .replace(/\/+$/, "");

const http = axios.create({
  baseURL: base,
  withCredentials: false,
  timeout: 20000,
});

/* ==========================================
   ENVIRONMENT-BASED PUBLIC ENDPOINT
   ========================================== */

function url(key, suffix) {
  if (
    !/^bb_pub_[A-Za-z0-9_-]+$/.test(key) ||
    !/^\/(?!\/)/.test(path) ||
    !base
  ) {
    throw new Error("Invalid widget configuration.");
  }

  return `${path}/${encodeURIComponent(key)}/${suffix}`;
}

/* ==========================================
   VISITOR AUTHORIZATION
   ========================================== */

function authorization(token) {
  if (typeof token !== "string" || !token.trim()) {
    throw new Error("Visitor session is unavailable.");
  }

  return {
    Authorization: `Bearer ${token}`,
  };
}

/* ==========================================
   PUBLIC AXIOS REQUEST
   ========================================== */

async function request(key, suffix, options) {
  try {
    const response = await http.request({
      url: url(key, suffix),
      ...options,
    });

    if (response.data?.success !== true) {
      throw new Error("Unexpected widget response.");
    }

    return response.data.data;
  } catch (error) {
    const data = error.response?.data;

    const failure = new Error(
      data?.message || error.message || "Connection failed.",
    );

    failure.status = error.response?.status || 0;

    failure.code = data?.code;

    failure.errors = data?.errors;
    const retry = error.response?.headers?.["retry-after"];
    const seconds = Number(retry);
    failure.retryAfterMs = retry && Number.isFinite(seconds)
      ? Math.max(1000, seconds * 1000) : 60000;

    failure.cancelled = axios.isCancel(error);

    throw failure;
  }
}

/* ==========================================
   PUBLIC WEBSITE CHAT API
   ========================================== */

export const publicWebchatApi = {
  /* PUBLIC WIDGET CONFIGURATION */

  config: (key, signal) =>
    request(key, "config", {
      method: "GET",
      signal,
    }),

  /* SEND VISITOR MESSAGE */

  send: (key, token, text, idempotencyKey, signal, contact) => {
    const data = { text };

    if (contact && Object.keys(contact).length) {
      data.contact = contact;
    }

    return request(key, "messages", {
      method: "POST",

      headers: {
        ...authorization(token),

        "Idempotency-Key": idempotencyKey,
      },

      data,
      signal,
    });
  },

  /* MESSAGE HISTORY + HANDOVER STATE */

  messages: (key, token, after = 0, signal) =>
    request(key, "messages", {
      method: "GET",

      headers: authorization(token),

      params: {
        after_seq: after,
        limit: 50,
      },

      signal,
    }),

  typing: (key, token, active) => request(key, "typing", {
    method: "POST", headers: authorization(token), data: { active: active === true },
  }),
  stopTypingKeepalive: (key, token) => {
    try {
      return fetch(base + url(key, "typing"), {
        method: "POST", keepalive: true, credentials: "omit",
        headers: { ...authorization(token), "Content-Type": "application/json" },
        body: JSON.stringify({ active: false }),
      }).catch(() => {});
    } catch { return Promise.resolve(); }
  },

  /* CANCEL / END HUMAN HANDOVER */

  cancelHandover: (key, token, signal) =>
    request(key, "handover/cancel", {
      method: "POST",

      headers: authorization(token),

      signal,
    }),
};