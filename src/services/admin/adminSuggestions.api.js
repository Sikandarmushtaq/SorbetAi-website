import { makeModuleApi } from "../supportSuggestionClient";
export const adminSuggestionsApi = makeModuleApi(
  process.env.REACT_APP_API_ADMIN_SUGGESTIONS_PATH,
);
