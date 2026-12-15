import { requiredApiPath } from "../apiConfig";
import { apiRequest } from "../apiClient";

const BASE = requiredApiPath(
  process.env.REACT_APP_API_KNOWLEDGE_PATH,
  "REACT_APP_API_KNOWLEDGE_PATH",
);
const SECTIONS = {
  FAQs: "faqs",
  Promotions: "promotions",
  Documents: "documents",
  Website: "website",
  "Chat Training": "chat-training",
};
const id = (value) => encodeURIComponent(String(value));
const resource = (section) => SECTIONS[section] || section;
const path = (value) => `${BASE}/${value}`;
const call = (url, method = "GET", body, signal) =>
  apiRequest(path(url), { method, body, signal });
const query = (params) =>
  new URLSearchParams(
    Object.entries(params).filter(
      ([, v]) => v !== undefined && v !== null && v !== "",
    ),
  ).toString();

export const knowledgeApi = {
  isConfigured: () => true,
  overview: () => call("overview"),
  applicability: (section, isApplicable) =>
    call("applicability", "PATCH", {
      section:
        section === "Chat Training" ? "chat_training" : resource(section),
      is_applicable: isApplicable,
    }),
  list: (section) => call(resource(section)),
  create: (section, body) => call(resource(section), "POST", body),
  update: (section, entryId, body) =>
    call(`${resource(section)}/${id(entryId)}`, "PATCH", body),
  remove: (section, entryId) =>
    call(`${resource(section)}/${id(entryId)}`, "DELETE"),
  getDocument: (documentId) => call(`documents/${id(documentId)}`),
  uploadDocument: (formData) => call("documents", "POST", formData),
  downloadDocument: (documentId) =>
    call(`documents/${id(documentId)}/download-url`, "POST"),
  website: () => call("website"),
  saveWebsite: (url) => call("website/crawl", "POST", { url }),
  removeWebsite: () => call("website", "DELETE"),
  // New Phase 2+ knowledge explorer and review endpoints.
  items: ({ signal, ...params } = {}) =>
    call(
      `items?${query({ page: 1, page_size: 20, ...params })}`,
      "GET",
      undefined,
      signal,
    ),
  item: (itemId, params = {}) => call(`items/${id(itemId)}?${query(params)}`),
  search: (searchText, limit = 20, { source_type, status, signal } = {}) => {
    const text = String(searchText || "").trim();

    if (!text || text.length > 200) {
      throw new Error("Search must contain 1–200 characters.");
    }

    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new Error("Search limit must be 1–50.");
    }

    return call(
      "search",
      "POST",
      {
        query: text,
        limit,

        ...(source_type ? { source_type } : {}),

        ...(status ? { status } : {}),
      },
      signal,
    );
  },
  testRetrieval: (question) => call("test-retrieval", "POST", { question }),
  processing: ({ signal, ...params } = {}) =>
    call(`processing-status?${query(params)}`, "GET", undefined, signal),
  review: (itemId, params = {}) =>
    call(`items/${id(itemId)}/review?${query(params)}`),
  correction: (itemId, expectedVersion, content) =>
    call(`items/${id(itemId)}/correction`, "PUT", {
      expected_version: expectedVersion,
      content,
    }),
  removeCorrection: (itemId, expectedVersion) =>
    call(
      `items/${id(itemId)}/correction?${query({ expected_version: expectedVersion })}`,
      "DELETE",
    ),
  accept: (itemId, body) => call(`items/${id(itemId)}/accept`, "POST", body),
  reindex: (itemId, body) => call(`items/${id(itemId)}/reindex`, "POST", body),
  reject: (itemId, expectedVersion) =>
    call(`items/${id(itemId)}/reject`, "POST", {
      expected_version: expectedVersion,
    }),
  approve: (itemId, expectedVersion) =>
    call(`items/${id(itemId)}/approve`, "POST", {
      expected_version: expectedVersion,
    }),
};
