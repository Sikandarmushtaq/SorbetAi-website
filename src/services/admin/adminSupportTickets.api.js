import { makeModuleApi } from "../supportSuggestionClient";
export const adminSupportTicketsApi = makeModuleApi(
  process.env.REACT_APP_API_ADMIN_SUPPORT_PATH,
);
