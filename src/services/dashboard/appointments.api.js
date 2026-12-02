import { createResourceApi } from '../apiClient';

const resource = createResourceApi('appointments');

export const appointmentsApi = {
  ...resource,

  request: (options = {}) => {
    const method = (
      options.method || 'GET'
    ).toUpperCase();

    const expectedStatus =
      method === 'POST' &&
      options.action !== 'import'
        ? 201
        : 200;

    return resource.request({
      ...options,
      method,
      expectedStatus,
      requireSuccess: !options.csv,
    });
  },
};