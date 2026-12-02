import { DashboardApiError } from "../apiClient";

/* ==========================================
   RECORD ID
   ========================================== */

export function recordId(record, kind) {
  return record?.id ?? record?.[`${kind}_id`];
}

/* ==========================================
   NORMALIZE RECORD RESPONSE
   ========================================== */

export function unwrapCommerceRecord(data, kind) {
  const value = data?.[kind] ?? data;

  if (!value || !recordId(value, kind)) {
    throw new DashboardApiError(
      "Record details were not returned.",
      "INVALID_RECORD"
    );
  }

  return value;
}

/* ==========================================
   OPTIMISTIC LOCK VERSION
   ========================================== */

export function versionOf(record) {
  const version = record?.version;

  if (!Number.isInteger(version) || version < 0) {
    throw new DashboardApiError(
      "Record version is missing or invalid. Refresh before updating.",
      "VERSION_MISSING"
    );
  }

  return version;
}

/* ==========================================
   SECURE IDEMPOTENCY REQUEST KEY
   ========================================== */

export function newRequestKey() {
  const browserCrypto =
    typeof window !== "undefined"
      ? window.crypto
      : null;

  if (!browserCrypto) {
    throw new DashboardApiError(
      "Secure request key generation is unavailable.",
      "CRYPTO_UNAVAILABLE"
    );
  }

  // Modern browser support

  if (typeof browserCrypto.randomUUID === "function") {
    return browserCrypto.randomUUID();
  }

  // Compatibility fallback using secure random bytes

  if (
    typeof browserCrypto.getRandomValues !== "function"
  ) {
    throw new DashboardApiError(
      "Your browser does not support secure request keys.",
      "CRYPTO_UNAVAILABLE"
    );
  }

  const bytes = new Uint8Array(16);

  browserCrypto.getRandomValues(bytes);

  // UUID version 4

  bytes[6] = (bytes[6] & 0x0f) | 0x40;

  // RFC UUID variant

  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(
    bytes,
    (byte) => byte.toString(16).padStart(2, "0")
  ).join("");

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}

/* ==========================================
   AUTHENTICATED SERVER CSV DOWNLOAD
   ========================================== */

export function downloadServerCsv(csv, filename) {
  if (
    typeof csv !== "string" &&
    !(csv instanceof Blob)
  ) {
    throw new DashboardApiError(
      "The server did not return a valid CSV file.",
      "CSV_INVALID"
    );
  }

  const blob =
    csv instanceof Blob
      ? csv
      : new Blob([csv], {
          type: "text/csv;charset=utf-8",
        });

  const url = URL.createObjectURL(blob);

  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = filename || "bellbee-export.csv";
  anchor.style.display = "none";

  try {
    document.body.appendChild(anchor);

    anchor.click();
  } finally {
    anchor.remove();

    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }
}

/* ==========================================
   NORMALIZE CATALOGUE RESPONSE
   ========================================== */

function getCatalogueItems(response) {
  if (Array.isArray(response)) {
    return response;
  }

  const items =
    response?.items ??
    response?.services ??
    response?.products ??
    response?.results;

  if (!Array.isArray(items)) {
    throw new DashboardApiError(
      "Invalid catalogue response.",
      "INVALID_LIST"
    );
  }

  return items;
}

/* ==========================================
   LOAD COMPLETE PRODUCT / SERVICE CATALOGUE

   Used by:
   - Orders
   - Appointments
   - Product selection
   - Service selection

   Supports backend pagination.
   Prevents duplicate records.
   Preserves all supplied query filters.
   ========================================== */

export async function loadCatalogue(api, query = {}) {
  if (!api || typeof api.request !== "function") {
    throw new DashboardApiError(
      "The catalogue API is unavailable.",
      "INVALID_API"
    );
  }

  const records = [];
  const seen = new Set();

  const pageSize = 100;
  const maxPages = 1000;

  let page = 1;
  let hasMore = true;

  while (hasMore) {
    if (page > maxPages) {
      throw new DashboardApiError(
        "The catalogue exceeded the pagination safety limit.",
        "PAGINATION_LIMIT"
      );
    }

    const response = await api.request({
      query: {
        ...query,
        page,
        page_size: pageSize,
      },
    });

    const items = getCatalogueItems(response);

    const total = response?.total;

    const reportedPageSize = response?.page_size;

    const effectivePageSize =
      Number.isInteger(reportedPageSize) &&
      reportedPageSize > 0
        ? reportedPageSize
        : pageSize;

    /* Validate backend pagination metadata */

    if (
      total != null &&
      (!Number.isInteger(total) || total < 0)
    ) {
      throw new DashboardApiError(
        "Invalid catalogue total.",
        "INVALID_LIST"
      );
    }

    /* Validate and collect records */

    for (const item of items) {
      const id =
        item?.id ??
        item?.product_id ??
        item?.service_id;

      if (!id) {
        throw new DashboardApiError(
          "A catalogue record is missing its ID.",
          "INVALID_RECORD"
        );
      }

      const normalizedId = String(id);

      if (seen.has(normalizedId)) {
        throw new DashboardApiError(
          "Catalogue changed while loading. Refresh and retry.",
          "INVALID_LIST"
        );
      }

      seen.add(normalizedId);

      records.push(item);
    }

    /* Backend returned the total record count */

    if (total != null) {
      if (records.length >= total) {
        hasMore = false;
      } else if (items.length === 0) {
        throw new DashboardApiError(
          "Incomplete catalogue response. Refresh and retry.",
          "INVALID_LIST"
        );
      }
    } else {
      /* Compatibility with responses without total */

      hasMore = items.length >= effectivePageSize;
    }

    if (hasMore) {
      page += 1;
    }
  }

  return records;
}