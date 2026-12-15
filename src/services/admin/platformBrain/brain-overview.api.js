import { apiRequest } from "./platform.api";

// Phase 2+ /overview is distinct from the Phase 1 /knowledge/overview.
import { requiredPlatformPath } from "./platform.api";

const OVERVIEW_PATH = requiredPlatformPath(
  process.env.REACT_APP_API_ADMIN_BRAIN_OVERVIEW_PATH,
  "REACT_APP_API_ADMIN_BRAIN_OVERVIEW_PATH",
);
const CONFIG_PATH = requiredPlatformPath(
  process.env.REACT_APP_API_ADMIN_BRAIN_CONFIG_PATH,
  "REACT_APP_API_ADMIN_BRAIN_CONFIG_PATH",
);

export const brainOverviewApi = {
  isConfigured: () => true,
  request: () => apiRequest(OVERVIEW_PATH),
};

export const brainConfigApi = {
  isConfigured: () => true,
  get: () => apiRequest(CONFIG_PATH),
  update: (changes, expectedVersion) =>
    apiRequest(CONFIG_PATH, {
      method: "PATCH",
      body: { expected_version: expectedVersion, ...changes },
    }),
};
