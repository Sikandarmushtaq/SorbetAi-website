import { apiRequest } from './apiClient';
import { AUTH_PATHS } from './apiConfig';

function post(path, body) {
  return apiRequest(path, { method: 'POST', body });
}

export const authApi = {
  signIn: (email, password) => post(AUTH_PATHS.login, { email, password }),
  signUp: (details) => post(AUTH_PATHS.signup, details),
  signInWithGoogle: (token) => post(AUTH_PATHS.google, { token }),
  completeOnboarding: (details) => post(AUTH_PATHS.googleOnboard, details),
  verifyEmail: (token) => post(AUTH_PATHS.verifyEmail, { token }),
  resendVerification: (email) => post(AUTH_PATHS.resendVerification, { email }),
  forgotPassword: (email) => post(AUTH_PATHS.forgotPassword, { email }),
  updateProfile: (body) => apiRequest(AUTH_PATHS.me, { method: 'PATCH', body }),
  changePassword: (currentPassword, newPassword) => post(AUTH_PATHS.changePassword, {
    current_password: currentPassword,
    new_password: newPassword,
  }),
  resetPassword: (token, newPassword) => post(AUTH_PATHS.resetPassword, { token, new_password: newPassword }),
};

export function accountRestrictionCode(user) {
  const status = String(user?.status ?? user?.account_status ?? '').toLowerCase();
  if (status === 'deleted' || user?.deleted_at) return 'REFRESH_TOKEN_INVALID';
  if (status === 'suspended' || user?.is_suspended === true) return 'AUTH_403_SUSPENDED';
  if (status === 'inactive') return 'AUTH_403_INACTIVE';
  if (status === 'pending' || user?.is_verified === false) return 'AUTH_403_UNVERIFIED';
  if (user?.is_active === false) return 'AUTH_403_INACTIVE';
  return '';
}

export function authErrorMessage(error) {
  const messages = {
    AUTH_403_INACTIVE: 'Your account is inactive. Please contact Bellbee Support to restore access.',
    AUTH_403_SUSPENDED: 'Your account is suspended. Please contact Bellbee Support for assistance.',
    AUTH_403_UNVERIFIED: 'Please verify your email address before signing in.',
    AUTH_403_EMAIL_NOT_VERIFIED: 'Please verify your email address before signing in.',
    REFRESH_TOKEN_INVALID: 'Your session is no longer valid. Please sign in again.',
  };
  if (messages[error?.code]) return messages[error.code];
  if (Array.isArray(error?.errors) && error.errors.length) {
    return error.errors.map((field) => field.message).filter(Boolean).join(' ');
  }
  return error?.message || "Unable to complete authentication. Please try again.";
}

export function isPlatformSuperadmin(user) {
  return user?.is_superadmin === true || user?.role === 'superadmin';
}

// Only the authenticated backend role determines which dashboard opens.
export function dashboardDestination(state, user = null, goto = '') {
  if (isPlatformSuperadmin(user) || (goto === 'admin' && isPlatformSuperadmin(user))) {
    const from = state?.from;
    return /^\/admin(?:\/|$)/.test(from?.pathname || '') ? from : '/admin';
  }
  const target = state?.from;
  return /^\/dashboard(?:\/|$)/.test(target?.pathname || '') ? target : '/dashboard';
}