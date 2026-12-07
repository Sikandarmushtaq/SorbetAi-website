import { createResourceApi } from '../apiClient';

const resource = createResourceApi('orders');

function request(options = {}) {
  const method = (
    options.method || 'GET'
  ).toUpperCase();

  const expectedStatus =
    options.expectedStatus ??
    (
      method === 'POST' &&
      !['import', 'send-receipt'].includes(
        options.action
      )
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

export const ordersApi = {
  ...resource,

  request,

  list: ({
    search,
    status,
    page = 1,
    page_size = 20,
    date_from,
    date_to,
    signal,
  } = {}) =>
    request({
      method: 'GET',

      query: {
        search: search?.trim() || undefined,
        status,
        page,
        page_size,
        date_from,
        date_to,
      },

      signal,
    }),

  get: (id, signal) =>
    request({
      method: 'GET',
      id,
      signal,
    }),

  create: (body) =>
    request({
      method: 'POST',
      body,
    }),

  update: (id, body) =>
    request({
      method: 'PATCH',
      id,
      body,
    }),

  exportCsv: (filters = {}) =>
    request({
      method: 'GET',
      action: 'export',
      csv: true,

      query: {
        search: filters.search?.trim() || undefined,
        status: filters.status,
        source: filters.source,
        date_from: filters.date_from,
        date_to: filters.date_to,
      },
    }),

  sendReceipt: (id) => {
    if (!id) {
      throw new Error('Order ID is required.');
    }

    return request({
      method: 'POST',
      id,
      action: 'send-receipt',
      expectedStatus: 200,
    });
  },
};