import { apiRequest, DashboardApiError } from '../apiClient';
import { CURRENT_WORKSPACE_PATH, requiredApiPath } from '../apiConfig';

// Use the existing environment variable and central authenticated transport.
const ENV_NAME = 'REACT_APP_API_DASHBOARD_OVERVIEW_PATH';
const basePath = () => requiredApiPath(
  process.env.REACT_APP_API_DASHBOARD_OVERVIEW_PATH,
  ENV_NAME
);

export const DASHBOARD_STEP_KEYS = Object.freeze([
  'complete_profile',
  'ai_brain_setup',
  'free_plan_started',
  'ai_assistant_tested',
  'whatsapp_connected',
]);

const ACTIVITY_KEYS = [
  'total_chats',
  'total_customers',
  'total_orders',
  'total_appointments',
];

const isUuid = value =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

const isCount = value => Number.isInteger(value) && value >= 0;
const isText = value => typeof value === 'string' && value.trim().length > 0;

function workspaceHeaders(workspaceId) {
  if (!isUuid(workspaceId)) {
    throw new DashboardApiError(
      'Your current workspace is unavailable.',
      'WORKSPACE_INVALID',
      403
    );
  }
  return { 'X-Workspace-Id': workspaceId };
}

function invalidResponse() {
  return new DashboardApiError(
    'The server returned incomplete or invalid dashboard data. Please retry.',
    'DASHBOARD_INVALID_RESPONSE'
  );
}

// Validate fields consumed by the UI. Never substitute local completion flags.
function validateDashboard(data) {
  const setup = data?.setup;
  const steps = setup?.steps;
  if (
    !ACTIVITY_KEYS.every(key => isCount(data?.activity?.[key])) ||
    !Array.isArray(steps) ||
    steps.length !== DASHBOARD_STEP_KEYS.length ||
    setup.total_count !== DASHBOARD_STEP_KEYS.length ||
    !isCount(setup.completed_count) ||
    typeof setup.all_complete !== 'boolean'
  ) {
    throw invalidResponse();
  }

  steps.forEach((step, index) => {
    if (
      step?.key !== DASHBOARD_STEP_KEYS[index] ||
      !isText(step.title) ||
      !isCount(step.estimated_minutes) ||
      typeof step.completed !== 'boolean' ||
      typeof step.dismissed !== 'boolean' ||
      typeof step.fulfilled !== 'boolean' ||
      step.fulfilled !== (step.completed || step.dismissed)
    ) {
      throw invalidResponse();
    }
  });

  const fulfilledCount = steps.filter(step => step.fulfilled).length;
  const available = steps.filter(step => step.available !== false);
  const availableMode = steps.some(step => typeof step.available === 'boolean') ||
    setup.available_count !== undefined;
  if (availableMode && (setup.available_count !== available.length ||
      setup.available_completed_count !== available.filter(step => step.fulfilled).length)) throw invalidResponse();
  const firstIncomplete = available.find(step => !step.fulfilled);
  const next = setup.next_step;

  if (
    setup.completed_count !== fulfilledCount ||
    (!availableMode && setup.all_complete !== (fulfilledCount === steps.length)) ||
    (!availableMode && (firstIncomplete
      ? (
          next?.key !== firstIncomplete.key ||
          !isText(next.title) ||
          !isText(next.description) ||
          !isCount(next.estimated_minutes)
        )
      : next !== null))
  ) {
    throw invalidResponse();
  }

  return data;
}

// This is workspace context, not another dashboard stats endpoint.
export async function getDashboardWorkspace(signal, selectedWorkspaceId) {
  const headers = selectedWorkspaceId
    ? workspaceHeaders(selectedWorkspaceId)
    : undefined;
  const result = await apiRequest(CURRENT_WORKSPACE_PATH, { signal, headers });
  const workspace = result?.workspace || result;
  workspaceHeaders(workspace?.id);
  if (selectedWorkspaceId && workspace.id.toLowerCase() !== selectedWorkspaceId.toLowerCase()) {
    throw new DashboardApiError(
      'The selected workspace could not be verified.',
      'WORKSPACE_INVALID',
      403
    );
  }
  return { id: workspace.id, context: result };
}

export const dashboardOverviewApi = {
  isConfigured: () => Boolean(
    process.env.REACT_APP_API_DASHBOARD_OVERVIEW_PATH?.trim()
  ),

  // Central apiRequest handles JWT, errors, and the success envelope.
  async get(workspaceId, signal) {
    const data = await apiRequest(basePath(), {
      method: 'GET',
      headers: workspaceHeaders(workspaceId),
      expectedStatus: 200,
      requireSuccess: true,
      signal,
    });
    // Do not cache dashboard data: the GET response is private, no-store.
    return validateDashboard(data);
  },

  async dismiss(workspaceId, stepKey, signal) {
    if (!DASHBOARD_STEP_KEYS.includes(stepKey)) {
      throw new DashboardApiError(
        'Invalid dashboard setup step.',
        'VALIDATION_422',
        422
      );
    }

    const data = await apiRequest(
      `${basePath()}/setup-steps/${stepKey}/dismiss`,
      {
        method: 'POST',
        headers: {
          ...workspaceHeaders(workspaceId),
          'Content-Type': 'application/json',
        },
        expectedStatus: 202,
        requireSuccess: true,
        signal,
        // No request body or query parameters in the documented contract.
      }
    );

    if (data?.key !== stepKey || data.dismissed !== true) {
      throw invalidResponse();
    }

    return data;
  },
};