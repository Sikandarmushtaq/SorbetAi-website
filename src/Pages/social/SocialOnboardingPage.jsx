import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, ArrowLeft, CheckCircle2, RefreshCw, Sparkles } from "lucide-react";
import {
  clearSocialOnboardingContext,
  readSocialOnboardingContext,
  socialCommentsApi,
} from "../../services/dashboard/social-comments.api";
import { workspacesApi } from "../../services/dashboard/workspaces.api";
import { activateWorkspace, isWorkspaceId } from "../../services/workspaceScope";
import "./SocialPublicPages.css";

const RETURN_ERROR_TEXT = {
  denied: "Not connected.",
  expired: "The login has expired.",
  permissions_missing: "Please allow all permissions.",
  failed: "The login did not work.",
};

const INELIGIBLE_TEXT = {
  insufficient_page_role: "You need permission to moderate or manage this Page.",
  permission_not_granted:
    "Your login does not include this account. Log in again and select it.",
};

function confirmErrorText(error) {
  const code = error?.code;
  const reason = error?.data?.reason;
  if (code === "SOCIAL_409_ALREADY_CONNECTED") {
    return "This account, or its Facebook Page, is used in another workspace.";
  }
  if (code === "SOCIAL_409_CAPABILITY_UNAVAILABLE") {
    const missing = Array.isArray(error?.data?.missing_permissions)
      ? error.data.missing_permissions.join(", ")
      : "";
    return missing
      ? `Permissions are missing (${missing}). Please log in again.`
      : "Permissions are missing. Please log in again.";
  }
  if (code === "SOCIAL_422_IG_NOT_PROFESSIONAL") {
    return (
      INELIGIBLE_TEXT[reason] ||
      "This account cannot be connected. Please check its permissions and Page link."
    );
  }
  if (code === "SOCIAL_410_SESSION_EXPIRED" || error?.status === 410) {
    return "The login has expired. Please start again.";
  }
  if (code === "SOCIAL_404" || error?.status === 404) {
    return "This login session belongs to another workspace or user, or the account is no longer in this login.";
  }
  if (code === "SOCIAL_502_META_API_ERROR") {
    return "Meta did not accept this. Please start again.";
  }
  if (code === "SOCIAL_503_UNAVAILABLE") {
    return "Temporarily unavailable. Please try confirming again.";
  }
  return "Unable to connect this account. Please start again.";
}

export default function SocialOnboardingPage() {
  const navigate = useNavigate();
  const initializedRef = useRef(false);

  const [sessionId, setSessionId] = useState("");
  const [platform, setPlatform] = useState("");
  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [error, setError] = useState("");
  const [canRetryConfirm, setCanRetryConfirm] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const loadSession = useCallback(async (sid, savedContext, signal) => {
    setLoading(true);
    setError("");
    try {
      // Restore saved workspace before the first scoped request
      const directory = await workspacesApi.list(signal);
      if (signal?.aborted) return;
      const items = Array.isArray(directory?.items) ? directory.items : [];
      const savedId = savedContext?.workspaceId;
      const target =
        (savedId && isWorkspaceId(savedId)
          ? items.find((w) => w.id === savedId)
          : null) ||
        items.find((w) => w.is_default === true) ||
        items[0];

      if (!target || target.status !== "active" || target.can_access !== true) {
        setError("Your workspace is unavailable. Please open your dashboard and start again.");
        setLoading(false);
        return;
      }

      if (savedId && target.id === savedId) {
        await workspacesApi.saveLastSelected(target.id, signal).catch(() => {});
      }
      activateWorkspace(target.id);

      const response = await socialCommentsApi.listSessionAccounts(sid, signal);
      if (signal?.aborted) return;
      const list = Array.isArray(response?.data)
        ? response.data
        : Array.isArray(response)
          ? response
          : [];
      setAccounts(list);
      const firstEligible = list.find((acc) => acc.eligible !== false);
      if (firstEligible) setSelectedId(firstEligible.external_id);
      setLoading(false);
    } catch (err) {
      if (signal?.aborted || err.code === "REQUEST_CANCELLED") return;
      setError(confirmErrorText(err));
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const sid = (params.get("social_session") || "").trim();
    const socialResult = (params.get("social") || "").trim();
    const savedContext = readSocialOnboardingContext();
    setPlatform(savedContext?.platform || "");

    // Remove query parameters after reading them
    if (window.location.search) {
      window.history.replaceState({}, "", window.location.pathname);
    }

    if (sid) {
      setSessionId(sid);
      const controller = new AbortController();
      loadSession(sid, savedContext, controller.signal);
      return;
    }

    const message = RETURN_ERROR_TEXT[socialResult] || RETURN_ERROR_TEXT.failed;
    setLoading(false);
    setError(message);

    // If returning from a Connect Wizard step failure/cancel, report it to the wizard
    if (savedContext?.wizardId && savedContext?.wizardConfiguration) {
      if (savedContext.workspaceId && isWorkspaceId(savedContext.workspaceId)) {
        activateWorkspace(savedContext.workspaceId);
      }
      socialCommentsApi
        .failWizardStep(
          savedContext.wizardId,
          savedContext.wizardConfiguration,
          message,
        )
        .catch(() => {});
    }
  }, [loadSession]);

  async function handleConfirm() {
    if (!sessionId || !selectedId || confirming) return;
    setConfirming(true);
    setError("");
    setCanRetryConfirm(false);
    try {
      await socialCommentsApi.confirmSessionAccount(sessionId, selectedId);
      clearSocialOnboardingContext();
      navigate("/dashboard/social-comments", {
        replace: true,
        state: { socialConnected: true },
      });
    } catch (err) {
      setError(confirmErrorText(err));
      setCanRetryConfirm(err?.code === "SOCIAL_503_UNAVAILABLE");
    } finally {
      setConfirming(false);
    }
  }

  function handleBackToAccounts() {
    clearSocialOnboardingContext();
    navigate("/dashboard/social-comments", { replace: true });
  }

  return (
    <main className="sc-standalone-page">
      <span className="sc-standalone-blob sc-standalone-blob-one" aria-hidden="true" />
      <span className="sc-standalone-blob sc-standalone-blob-two" aria-hidden="true" />

      <section className="sc-standalone-card">
        <span className="sc-standalone-eyebrow">
          <Sparkles size={14} />
          Social Comments Connection
        </span>

        <h1>
          Connect your <em>account</em>
        </h1>

        <p className="sc-standalone-lead">
          Choose the Facebook Page or Instagram account you want to connect for
          comment management.
        </p>

        {loading ? (
          <div className="sc-status-box" role="status">
            <RefreshCw size={18} />
            <div>
              <strong>Loading your accounts…</strong>
              <p>Restoring your workspace and fetching eligible accounts from Meta.</p>
            </div>
          </div>
        ) : (
          <>
            {error && (
              <div className="sc-status-box is-error" role="alert">
                <AlertCircle size={18} />
                <div>
                  <strong>Connection could not be completed</strong>
                  <p>{error}</p>
                </div>
              </div>
            )}

            {sessionId && !error && accounts.length === 0 && (
              <div className="sc-status-box is-warning" role="status">
                <AlertCircle size={18} />
                <div>
                  <strong>No account found.</strong>
                  <p>
                    {platform === "instagram"
                      ? "It must be a professional account that is linked to a Facebook Page."
                      : "No eligible account was returned for this login."}
                  </p>
                </div>
              </div>
            )}

            {accounts.length > 0 && (
              <div className="sc-account-list" role="radiogroup" aria-label="Select account">
                {accounts.map((acc) => {
                  const eligible = acc.eligible !== false;
                  const isSelected = selectedId === acc.external_id;
                  return (
                    <button
                      key={acc.external_id}
                      type="button"
                      disabled={!eligible || confirming}
                      className={`sc-account-option ${isSelected ? "is-selected" : ""}`}
                      onClick={() => setSelectedId(acc.external_id)}
                    >
                      <span className="sc-account-avatar">
                        {acc.picture_url ? (
                          <img
                            src={acc.picture_url}
                            alt=""
                            style={{ width: "100%", height: "100%", objectFit: "cover" }}
                          />
                        ) : (
                          String(acc.name || acc.username || "A").slice(0, 1).toUpperCase()
                        )}
                      </span>
                      <span className="sc-account-meta">
                        <strong>{acc.name || acc.username || acc.external_id}</strong>
                        <span>
                          {acc.platform}
                          {acc.username ? ` · @${acc.username}` : ""}
                        </span>
                        {!eligible && (
                          <span className="sc-account-ineligible">
                            {INELIGIBLE_TEXT[acc.ineligible_reason] ||
                              "This account is not eligible to connect."}
                          </span>
                        )}
                      </span>
                      {isSelected && eligible && <CheckCircle2 size={18} />}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="sc-standalone-actions">
              {sessionId && accounts.some((a) => a.eligible !== false) && (
                <button
                  type="button"
                  className="sc-btn-primary"
                  disabled={!selectedId || confirming}
                  onClick={handleConfirm}
                >
                  {confirming
                    ? "Connecting…"
                    : canRetryConfirm
                      ? "Try confirming again"
                      : "Connect selected account"}
                </button>
              )}

              <button
                type="button"
                className="sc-btn-secondary"
                disabled={confirming}
                onClick={handleBackToAccounts}
              >
                <ArrowLeft size={15} />
                {sessionId && accounts.some((a) => a.eligible !== false)
                  ? "Cancel"
                  : "Start again"}
              </button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
