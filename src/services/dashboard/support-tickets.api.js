import { makeModuleApi } from "../supportSuggestionClient";
export const supportTicketsApi = makeModuleApi(
  process.env.REACT_APP_API_SUPPORT_TICKETS_PATH,
);
