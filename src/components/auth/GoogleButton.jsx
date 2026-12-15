import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  referralFromSearch,
  rememberGoogleReferral,
  clearGoogleReferral,
  stageGoogleReferral,
} from "../../services/referral-attribution";
import { useAuth } from "../../context/AuthContext";
import { authApi, authErrorMessage } from "../../services/auth.api";
import { readJwtPayload } from "../../services/apiClient";
import "./GoogleButton.css";

const clientId = String(process.env.REACT_APP_GOOGLE_CLIENT_ID || "").trim();
const scriptUrl = String(process.env.REACT_APP_GOOGLE_SCRIPT_URL || "").trim();
let loadingScript;
let initializedGoogle;
let activeCredentialHandler;

function initializeGoogle(google) {
  if (initializedGoogle === google) return;
  google.initialize({
    client_id: clientId,
    ux_mode: "popup",
    callback: (response) => activeCredentialHandler?.(response),
  });
  initializedGoogle = google;
}

function loadGoogle() {
  if (!clientId || !scriptUrl)
    return Promise.reject(new Error("Google Sign-In is not configured."));
  if (window.google?.accounts?.id)
    return Promise.resolve(window.google.accounts.id);
  if (!loadingScript) {
    loadingScript = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.async = true;
      script.src = scriptUrl;
      script.onload = () => resolve(window.google?.accounts?.id);
      script.onerror = () => {
        script.remove();
        loadingScript = undefined;
        reject(new Error("Google Sign-In could not load."));
      };
      document.head.append(script);
    });
  }
  return loadingScript;
}

function getGoogleAvatar(credential) {
  try {
    const picture = new URL(readJwtPayload(credential)?.picture);
    if (
      picture.protocol === "https:" &&
      picture.hostname.endsWith(".googleusercontent.com")
    ) {
      return picture.href;
    }
  } catch {
    // The Google profile may have no picture.
  }
  return undefined;
}

export default function GoogleButton({ referralCode } = {}) {
  const { search } = useLocation();
  const referralRef = useRef("");
  referralRef.current = referralCode ?? referralFromSearch(search);
  const clickedReferral = useRef(null);
  const container = useRef(null);
  const signingIn = useRef(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const { saveSession } = useAuth();

  useEffect(() => {
    const element = container.current;
    let active = true;
    const handleCredential = async ({ credential }) => {
      if (!active || signingIn.current) return;
      if (typeof credential !== "string" || !credential.trim()) {
        setError("Google Sign-In did not return a token. Please try again.");
        return;
      }
      signingIn.current = true;
      const submittedReferral = clickedReferral.current ?? referralRef.current;
      clickedReferral.current = null;
      stageGoogleReferral(submittedReferral);
      setError("");
      setStatus("Signing in with Google…");
      try {
        const result = await authApi.signInWithGoogle(credential);
        if (active) {
          if (
            !result?.user?.id ||
            !result?.tokens?.access_token ||
            !result?.tokens?.refresh_token
          ) {
            throw new Error(
              "Google Sign-In did not return a complete session. Please try again.",
            );
          }
          // The Google login request is token-only. Persist the code for onboarding only.
          if (result.is_onboarded === false && result.user?.id) {
            rememberGoogleReferral(result.user.id, submittedReferral);
          } else {
            clearGoogleReferral();
          }
          const confirmed = await saveSession(result.tokens, {
            userId: result.user?.id,
            isOnboarded: result.is_onboarded,
            avatarUrl: getGoogleAvatar(credential),
          });
          if (!confirmed)
            throw new Error("Unable to verify your session. Please try again.");
        }
      } catch (error) {
        if (active) setError(authErrorMessage(error));
      } finally {
        signingIn.current = false;
        if (active) setStatus("");
      }
    };

    loadGoogle()
      .then((google) => {
        if (!active) return;
        if (!google) throw new Error("Google Sign-In could not load.");
        initializeGoogle(google);
        activeCredentialHandler = handleCredential;
        google.renderButton(element, {
          click_listener: () => {
            clickedReferral.current = referralRef.current;
            stageGoogleReferral(clickedReferral.current);
          },
          theme: "outline",
          size: "large",
          text: "continue_with",
          shape: "pill",
          width: Math.max(200, Math.min(400, Math.floor(element.clientWidth))),
        });
      })
      .catch((error) => {
        if (active) setError(authErrorMessage(error));
      });

    return () => {
      active = false;
      if (activeCredentialHandler === handleCredential)
        activeCredentialHandler = undefined;
      element.replaceChildren();
    };
  }, [saveSession]);

  return (
    <div className="auth-google">
      <div
        ref={container}
        aria-busy={Boolean(status)}
        style={{ minHeight: 40 }}
      />
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
