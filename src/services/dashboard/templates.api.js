import {
  channelsApi,
  getWhatsAppChannel,
  getActiveWhatsAppEndpoints,
} from "./channels.api";

export const templatesApi = {
  isConfigured: channelsApi.isConfigured,
  listEndpoints: async () =>
    getActiveWhatsAppEndpoints(getWhatsAppChannel(await channelsApi.summary())),
  list: (endpointId, refresh = false, signal) =>
    channelsApi.templates(endpointId, refresh, signal),
  // Existing automation and campaign consumers use this read-only adapter.
  request: async ({ method = "GET", query = {}, endpointId } = {}) => {
    if (method.toUpperCase() !== "GET")
      throw new Error(
        "Template mutations are not supported by the documented API.",
      );
    if (!endpointId) {
      const endpoints = await templatesApi.listEndpoints();
      if (!endpoints.length) return { items: [] };
      if (endpoints.length !== 1)
        throw new Error("Select a WhatsApp number before loading templates.");
      endpointId = endpoints[0].id;
    }
    return templatesApi.list(endpointId, query.refresh === true);
  },
};
