import { apiRequest } from '../apiClient';
import { requiredApiPath } from '../apiConfig';

const base = () =>
  requiredApiPath(
    process.env.REACT_APP_API_PROFILE_NOTIFICATIONS_PATH,
    'REACT_APP_API_PROFILE_NOTIFICATIONS_PATH'
  );

export const profileNotificationsApi = {
  isConfigured: () =>
    Boolean(
      process.env.REACT_APP_API_PROFILE_NOTIFICATIONS_PATH
    ),

  getSettings: () =>
    apiRequest(base(), {
      method: 'GET',
      requireSuccess: true,
    }),

  saveSettings: settings => {
    if (
      !Array.isArray(settings) ||
      settings.length < 1 ||
      settings.length > 14
    ) {
      throw new Error(
        'Select between 1 and 14 notification settings.'
      );
    }

    const unique = new Set();

    const payload = settings.map(item => {
      if (
        typeof item.type !== 'string' ||
        typeof item.in_app !== 'boolean' ||
        typeof item.email !== 'boolean' ||
        unique.has(item.type)
      ) {
        throw new Error(
          'Invalid notification settings.'
        );
      }

      unique.add(item.type);

      return {
        type: item.type,
        in_app: item.in_app,
        email: item.email,
      };
    });

    return apiRequest(base(), {
      method: 'PATCH',
      body: {
        settings: payload,
      },
      requireSuccess: true,
    });
  },
};