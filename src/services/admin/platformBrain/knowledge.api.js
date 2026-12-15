import { requiredPlatformPath } from "./platform.api";
import { apiRequest } from "./platform.api";

const BASE = requiredPlatformPath(
  process.env.REACT_APP_API_ADMIN_BRAIN_KNOWLEDGE_PATH,
  "REACT_APP_API_ADMIN_BRAIN_KNOWLEDGE_PATH",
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

    if (!text || text.length > 2000) {
      throw new Error("Search must contain 1–2,000 characters.");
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
  testRetrieval: (question) => {
    const text = String(question || "").trim();
    if (!text || text.length > 2000)
      throw new Error("Question must contain 1–2,000 characters.");
    return call("test-retrieval", "POST", { question: text });
  },
  processing: ({ signal, ...params } = {}) =>
    call(`processing-status?${query(params)}`, "GET", undefined, signal),
  review: (itemId, params = {}) =>
    call(`items/${id(itemId)}/review?${query(params)}`),
  // Load every page of the same extraction before allowing acceptance.
  async fullReview(itemId) {
    let first;
    const items = [];
    const seen = new Set();
    for (let page = 1; page <= 1000; page += 1) {
      const current = await knowledgeApi.review(itemId, {
        page,
        page_size: 50,
      });
      const batch = current?.pages;
      if (
        String(current?.item_id) !== String(itemId) ||
        !Number.isInteger(current?.source_version) ||
        !Array.isArray(batch?.items) ||
        batch.page !== page ||
        !Number.isInteger(batch.total) ||
        batch.total < 0
      ) {
        throw new Error("Invalid review response. Reload the source.");
      }
      if (
        first &&
        (current.source_version !== first.source_version ||
          current.extraction_hash !== first.extraction_hash ||
          batch.total !== first.pages.total ||
          current.can_accept !== first.can_accept)
      ) {
        throw new Error(
          "The extraction changed during review. Reload the source.",
        );
      }
      first ||= current;
      for (const row of batch.items) {
        if (!Number.isInteger(row.page) || seen.has(row.page)) {
          throw new Error("Review pages changed. Reload the source.");
        }
        seen.add(row.page);
        items.push(row);
      }
      if (items.length === batch.total) {
        return {
          ...first,
          pages: { ...first.pages, items },
          review_complete: true,
        };
      }
      if (!batch.items.length || items.length > batch.total) {
        throw new Error("Incomplete review. Reload the source.");
      }
    }
    throw new Error(
      "Review is too large to load safely. Acceptance is disabled.",
    );
  },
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
