import { apiRequest } from '../apiClient';
import { requiredApiPath } from '../apiConfig';

const basePath = () =>
  requiredApiPath(
    process.env.REACT_APP_API_WORKSPACE_MEMBERS_PATH,
    'REACT_APP_API_WORKSPACE_MEMBERS_PATH'
  );

const isUuid = value =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    String(value || '')
  );

/* ==========================================
   ASSIGNABLE WORKSPACE MEMBERS
   ========================================== */

export const workspaceMembersApi = {
  isConfigured: () =>
    Boolean(
      process.env.REACT_APP_API_WORKSPACE_MEMBERS_PATH
    ),

  async assignable({ signal } = {}) {
    const query = new URLSearchParams({
      assignable: 'true',
    });

    const data = await apiRequest(
      `${basePath()}?${query.toString()}`,
      {
        method: 'GET',
        signal,
        requireSuccess: true,
      }
    );

    const members =
      Array.isArray(data)
        ? data
        : data?.items;

    if (!Array.isArray(members)) {
      throw new Error(
        'Invalid workspace members response.'
      );
    }

    const options = new Map();

    for (const membership of members) {

      if (
        typeof membership?.assignable !==
        'boolean'
      ) {
        throw new Error(
          'The backend has not returned member assignment permissions.'
        );
      }

      if (
        membership.assignable !== true
      ) {
        continue;
      }

      /*
       * Assignment requires a user UUID.
       * Never use membership IDs or AI Brain staff IDs.
       */

      const userId = String(
        membership.user_id ||
        membership.user?.id ||
        ''
      );

      if (!isUuid(userId)) {
        throw new Error(
          'An assignable member has an invalid user ID.'
        );
      }

      const person =
        membership.user || membership;

      const name =
        person.full_name ||
        person.name ||
        [
          person.first_name,
          person.last_name,
        ].filter(Boolean).join(' ') ||
        person.email ||
        'Team member';

      const role =
        membership.role || '';

      options.set(userId, {
        id: userId,

        label: role
          ? `${name} (${role})`
          : name,

        role,
      });
    }

    return [...options.values()];
  },
};