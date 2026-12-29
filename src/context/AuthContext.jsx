import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { AUTH_PATHS } from "../services/apiConfig";
import {
  accountRestrictionCode,
  authErrorMessage,
  isPlatformSuperadmin,
} from "../services/auth.api";

import {
  accessTokenExpiry,
  clearStoredSession,
  getCurrentUser,
  getStoredToken,
  isSessionStorageKey,
  logoutSession,
  storeSessionTokens,
} from "../services/apiClient";

const AuthContext = createContext(null);

const googleProfileKey = "bellbee_google_profile";

const signedOut = {
  user: null,
  isLoading: false,
  error: null,
  accessToken: "",
};

function getGoogleProfile(userId) {
  try {
    const profile = JSON.parse(window.localStorage.getItem(googleProfileKey));

    return profile?.userId === userId ? profile : null;
  } catch {
    return null;
  }
}

// Permanent authentication errors should
// end the login session.
//
// Network errors and server errors should
// allow retry without automatically logging out.
function isPermanentlyRejectedSession(error) {
  const status = error?.status;

  const endpoint = String(error?.endpoint || "");

  if (status === 401 || status === 403) {
    return true;
  }

  // Some backends use HTTP 400 when a refresh
  // token has expired or is invalid.
  if (status === 400 && endpoint.split("?")[0] === AUTH_PATHS.refresh) {
    return true;
  }

  return false;
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState({
    ...signedOut,
    isLoading: true,
  });

  const [sessionNotice, setSessionNotice] = useState("");
  const pendingValidation = useRef(null);
  const validationVersion = useRef(0);

  const refreshUser = useCallback((restart = false, background = false) => {
    if (!restart && pendingValidation.current) {
      return pendingValidation.current;
    }

    const version = ++validationVersion.current;

    const accessToken = getStoredToken("access");

    const refreshToken = getStoredToken("refresh");

    // No tokens: user remains signed out.
    if (!accessToken && !refreshToken) {
      pendingValidation.current = null;
      setSession(signedOut);

      return Promise.resolve(null);
    }

    // Initial login / account switch must be verified before rendering.
    // A scheduled recheck of an already verified session must not unmount
    // the dashboard. Backend rejection still clears access below.
    setSession((current) =>
      background && current.user?.id && !current.error
        ? current
        : { ...signedOut, isLoading: true },
    );

    const validation = (async () => {
      try {
        // Existing Axios API:
        // GET the configured AUTH_PATHS.me endpoint
        //
        // apiClient.js automatically refreshes
        // an expired access token when possible.
        const currentUser = await getCurrentUser();

        if (version !== validationVersion.current) {
          return null;
        }

        // Authentication was not confirmed.
        if (
          !currentUser?.id ||
          currentUser.is_verified !== true ||
          accountRestrictionCode(currentUser) ||
          !getStoredToken("access")
        ) {
          if (getStoredToken("access") || getStoredToken("refresh")) {
            clearStoredSession(accountRestrictionCode(currentUser));
          }
          setSession(signedOut);
          return null;
        }

        const googleProfile = getGoogleProfile(currentUser.id);

        const isOnboarded =
          currentUser.is_onboarded ??
          (currentUser.phone && currentUser.workspaces?.length
            ? true
            : googleProfile?.isOnboarded);

        const user = {
          ...currentUser,

          avatar_url: Object.prototype.hasOwnProperty.call(
            currentUser,
            "avatar_url",
          )
            ? currentUser.avatar_url
            : googleProfile?.avatarUrl,

          is_onboarded: isOnboarded,
        };

        window.localStorage.setItem("bellbee_user", JSON.stringify(user));

        setSession({
          user,
          isLoading: false,
          error: null,

          accessToken: getStoredToken("access"),
        });

        return user;
      } catch (error) {
        if (version !== validationVersion.current) {
          return null;
        }

        // Token invalid/revoked/expired:
        // clear session so route guards
        // redirect to /signin.
        if (isPermanentlyRejectedSession(error)) {
          clearStoredSession();
          setSession(signedOut);

          return null;
        }

        // Temporary network or backend error:
        // do not delete tokens.
        setSession({
          ...signedOut,
          error,
        });

        return null;
      } finally {
        if (version === validationVersion.current) {
          pendingValidation.current = null;
        }
      }
    })();

    pendingValidation.current = validation;

    return validation;
  }, []);

  const syncUser = useCallback(async () => {
    const fresh = await getCurrentUser();
    if (
      !fresh?.id ||
      fresh.is_verified !== true ||
      accountRestrictionCode(fresh) ||
      !getStoredToken("access")
    ) {
      await refreshUser(true);
      throw new Error("The updated account could not be verified.");
    }
    setSession((current) => {
      if (current.user?.id !== fresh.id || !getStoredToken("access"))
        return current;
      const updated = { ...current.user, ...fresh };
      window.localStorage.setItem("bellbee_user", JSON.stringify(updated));
      return {
        ...current,
        user: updated,
        accessToken: getStoredToken("access"),
      };
    });
    return fresh;
  }, [refreshUser]);

  // Synchronize login, logout and rotated tokens.
  useEffect(() => {
    const handleSessionUpdate = (event) => {
      if (event.detail?.reason) {
        setSessionNotice(authErrorMessage({ code: event.detail.reason }));
      } else if (getStoredToken("access") && !event.detail?.rotated) {
        setSessionNotice("");
      }
      if (event.detail?.rotated) {
        setSession((current) => ({
          ...current,

          accessToken: getStoredToken("access"),
        }));
      } else {
        refreshUser(true);
      }
    };

    let storageTimer;

    const handleStorage = (event) => {
      if (
        event.storageArea !== window.localStorage ||
        !isSessionStorageKey(event.key)
      ) {
        return;
      }

      clearTimeout(storageTimer);

      storageTimer = setTimeout(() => refreshUser(true), 80);
    };

    const handlePhoneVerificationRequired = () => {
      setSession((current) => {
        if (
          !current.user?.id ||
          isPlatformSuperadmin(current.user) ||
          current.user.phone_verification_required === true
        ) {
          return current;
        }
        const updated = {
          ...current.user,
          phone_verified: false,
          phone_verification_required: true,
        };
        window.localStorage.setItem("bellbee_user", JSON.stringify(updated));
        return { ...current, user: updated };
      });
    };

    window.addEventListener("bellbee:session-updated", handleSessionUpdate);
    window.addEventListener(
      "bellbee:phone-verification-required",
      handlePhoneVerificationRequired,
    );

    window.addEventListener("storage", handleStorage);

    // Check existing session when the app loads.
    refreshUser(true);

    return () => {
      validationVersion.current += 1;
      pendingValidation.current = null;

      clearTimeout(storageTimer);

      window.removeEventListener(
        "bellbee:session-updated",
        handleSessionUpdate,
      );
      window.removeEventListener(
        "bellbee:phone-verification-required",
        handlePhoneVerificationRequired,
      );

      window.removeEventListener("storage", handleStorage);
    };
  }, [refreshUser]);

  // Schedule a single recheck per access token, not per user object.
  // Browser clock skew must never create a zero-delay refresh loop.
  // An actual expired token is handled by the API client's 401 flow.
  const verifiedUserId = session.user?.id;
  const verifiedAccessToken = session.accessToken;

  useEffect(() => {
    const expiry = accessTokenExpiry(verifiedAccessToken);

    if (!verifiedUserId || !verifiedAccessToken || expiry === null) {
      return undefined;
    }

    const delay = Math.min(
      Math.max(30_000, expiry - Date.now()),
      2_147_483_647,
    );

    const timer = setTimeout(() => refreshUser(false, true), delay);

    return () => clearTimeout(timer);
  }, [verifiedUserId, verifiedAccessToken, refreshUser]);

  // Preserve the existing login and Google
  // authentication session-saving logic.
  const saveSession = useCallback(
    (tokens, googleProfile) => {
      if (
        googleProfile?.userId &&
        tokens?.access_token &&
        tokens?.refresh_token
      ) {
        const previousProfile = getGoogleProfile(googleProfile.userId);

        window.localStorage.setItem(
          googleProfileKey,

          JSON.stringify({
            ...previousProfile,
            ...googleProfile,
          }),
        );
      }

      storeSessionTokens(tokens);

      return refreshUser();
    },
    [refreshUser],
  );

  const { user, isLoading, error } = session;

  const needsOnboarding =
    !isPlatformSuperadmin(user) && user?.account_state !== "team" &&
    (user?.is_onboarded === false ||
      (user?.is_onboarded == null &&
        user?.phone === null &&
        user?.workspaces?.length === 0));

  // Mandatory owner phone verification flag from backend GET /auth/me or 403 handler
  const needsPhoneVerification =
    !isPlatformSuperadmin(user) &&
    user?.account_state !== "team" &&
    user?.phone_verification_required === true;

  return (
    <AuthContext.Provider
      value={{
        user,

        isLoading,

        sessionError: error,
        sessionNotice,
        clearSessionNotice: () => setSessionNotice(""),

        isAuthenticated: Boolean(
          user?.id &&
          user.is_verified === true &&
          !accountRestrictionCode(user) &&
          session.accessToken &&
          !isLoading &&
          !error,
        ),

        needsOnboarding,
        needsPhoneVerification,

        refreshUser,
        syncUser,

        saveSession,

        signOut: logoutSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }

  return context;
}
// The dashboard consumes the selected membership, not auth/me's first role.
// The account identity, tokens and session actions remain owned by AuthProvider.
export function WorkspaceAuthScope({ workspace, workspaces, children }) {
  const auth = useAuth();
  const user = {
    ...auth.user,
    workspaces,
    selected_workspace_id: workspace.id,
    active_workspace_id: workspace.id,
    current_workspace_id: workspace.id,
    current_workspace: workspace,
    workspace_role: workspace.role,
    role: workspace.role,
  };
  return <AuthContext.Provider value={{ ...auth, user }}>{children}</AuthContext.Provider>;
}