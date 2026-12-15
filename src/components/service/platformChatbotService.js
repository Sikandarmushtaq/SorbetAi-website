import axios from "axios";
import { publicWebchatApi } from "../../services/widget/webchat-public.api";
const origin = String(
  process.env.REACT_APP_API_BASE_URL || process.env.REACT_APP_API_URL || "",
)
  .trim()
  .replace(/\/+$/, "");
const discovery = String(
  process.env.REACT_APP_API_PLATFORM_CHATBOT_CONFIG_PATH || "",
).trim();
const root = String(process.env.REACT_APP_API_WEBCHAT_PUBLIC_PATH || "")
  .trim()
  .replace(/\/+$/, "");
const http = axios.create({
  baseURL: origin,
  withCredentials: false,
  timeout: 20000,
});
const validKey = (k) =>
  typeof k === "string" && /^bb_pub_[A-Za-z0-9_-]+$/.test(k);
function path(key, suffix) {
  if (!origin || !/^\/(?!\/)/.test(root) || !validKey(key))
    throw new Error("Chatbot configuration is unavailable.");
  return `${root}/${encodeURIComponent(key)}/${suffix}`;
}
async function request(url, options = {}) {
  if (!origin || !/^\/(?!\/)/.test(url))
    throw new Error("Chatbot API configuration is unavailable.");
  try {
    const r = await http.request({ url, ...options });
    if (r.data?.success !== true || !r.data.data)
      throw new Error("Invalid chatbot response.");
    return r.data.data;
  } catch (e) {
    const d = e.response?.data;
    const err = new Error(
      d?.message || e.message || "Chat service is unavailable.",
    );
    err.status = e.response?.status;
    err.code = d?.code;
    err.errors = d?.errors;
    throw err;
  }
}
export const officialChatbotApi = {
  discover: async (signal) => {
    const data = await request(discovery, { signal });
    if (!validKey(data.public_key))
      throw new Error("Official chatbot is not configured.");
    return data;
  },
  config: publicWebchatApi.config,
  session: (key, body, signal) =>
    request(path(key, "sessions"), { method: "POST", data: body, signal }),
  send: publicWebchatApi.send,
  messages: publicWebchatApi.messages,
  cancel: publicWebchatApi.cancelHandover,
  ws: (key) => {
    const url = new URL(path(key, "status/ws"), origin);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    return url.href;
  },
  icon: (key) => new URL(path(key, "icon"), origin).href,
  image: (key, product) =>
    new URL(path(key, `products/${encodeURIComponent(product)}/image`), origin)
      .href,
};
