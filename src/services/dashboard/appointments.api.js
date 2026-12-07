import { createResourceApi } from '../apiClient';

const resource = createResourceApi('appointments');

/* ==========================================
   CENTRAL APPOINTMENTS REQUEST
   ========================================== */

function request(options = {}) {
  const method = (
    options.method || 'GET'
  ).toUpperCase();

  const expectedStatus =
    options.expectedStatus ??
    (
      method === 'POST' &&
      options.action !== 'import'
        ? 201
        : 200
    );

  return resource.request({
    ...options,
    method,
    expectedStatus,
    requireSuccess: !options.csv,
  });
}

/* ==========================================
   APPOINTMENTS API
   ========================================== */

export const appointmentsApi = {
  ...resource,

  request,

  /* SERVER-SIDE APPOINTMENTS LIST */

  list: ({
    search,
    status,
    staff_id,
    service_id,
    location_id,
    date_from,
    date_to,
    page = 1,
    page_size = 20,
    signal,
  } = {}) =>
    request({
      method: 'GET',

      query: {
        search:
          search?.trim() || undefined,

        status,
        staff_id,
        service_id,
        location_id,
        date_from,
        date_to,
        page,
        page_size,
      },

      signal,
    }),

  /* APPOINTMENT DETAIL */

  get: (id, signal) =>
    request({
      method: 'GET',
      id,
      signal,
    }),

  /* CREATE APPOINTMENT */

  create: (body) =>
    request({
      method: 'POST',
      body,
    }),

  /* UPDATE / RESCHEDULE / CANCEL */

  update: (id, body) =>
    request({
      method: 'PATCH',
      id,
      body,
    }),

  /* LIVE SERVICE AVAILABILITY */

  availability: ({
    service_id,
    date,
    staff_id,
    location_id,
    pricing_option_id,
    signal,
  } = {}) => {
    if (!service_id || !date) {
      throw new Error(
        'Service and date are required to check availability.'
      );
    }

    return request({
      method: 'GET',
      action: 'availability',

      query: {
        service_id,
        date,
        staff_id,
        location_id,
        pricing_option_id,
      },

      signal,
    });
  },

  /* ==========================================
     COMPLETE CALENDAR MONTH

     Fetch every server page instead of
     silently showing only the first page.
     ========================================== */

  calendar: async ({
    date_from,
    date_to,
    signal,
  }) => {
    if (!date_from || !date_to) {
      throw new Error(
        'Calendar date range is required.'
      );
    }

    const items = [];
    const seen = new Set();

    const pageSize = 100;
    const maxPages = 1000;

    let page = 1;
    let total = null;
    let summary = null;

    while (true) {
      if (signal?.aborted) {
        throw new Error(
          'Calendar request cancelled.'
        );
      }

      if (page > maxPages) {
        throw new Error(
          'Calendar pagination limit reached. Please refresh.'
        );
      }

      const data =
        await appointmentsApi.list({
          date_from,
          date_to,
          page,
          page_size: pageSize,
          signal,
        });

      if (
        !Array.isArray(data?.items) ||
        !Number.isInteger(data?.total) ||
        data.total < 0
      ) {
        throw new Error(
          'Invalid appointment calendar response.'
        );
      }

      if (
        total !== null &&
        total !== data.total
      ) {
        throw new Error(
          'Appointments changed while loading. Refresh the calendar.'
        );
      }

      total = data.total;
      summary = data.summary ?? summary;

      for (const item of data.items) {
        const rawId =
          item?.id ??
          item?.appointment_id;

        if (!rawId) {
          throw new Error(
            'An appointment is missing its ID.'
          );
        }

        const id = String(rawId);

        if (seen.has(id)) {
          throw new Error(
            'Calendar records changed while loading. Please refresh.'
          );
        }

        seen.add(id);
        items.push(item);
      }

      if (items.length > total) {
        throw new Error(
          'Invalid calendar pagination.'
        );
      }

      if (items.length === total) {
        return {
          items,
          total,
          summary,
        };
      }

      if (!data.items.length) {
        throw new Error(
          'Incomplete calendar response. Please refresh.'
        );
      }

      page += 1;
    }
  },
};