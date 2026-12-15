import { makeModuleApi } from "../supportSuggestionClient";
export const suggestionsApi = makeModuleApi(
  process.env.REACT_APP_API_SUGGESTIONS_PATH,
);
