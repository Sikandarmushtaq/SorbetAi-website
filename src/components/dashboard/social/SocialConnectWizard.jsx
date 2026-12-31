import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, RefreshCw, Sparkles } from "lucide-react";
import { Panel } from "../common/DashboardUI";
import { useOptionalDashboardToast } from "../common/DashboardToastProvider";
import {
  readSocialWizardId,
  saveSocialOnboardingContext,
  saveSocialWizardId,
  socialCommentsApi,
} from "../../../services/dashboard/social-comments.api";

const WIZARD_CAPABILITIES = [
  { id: "chats", label: "Chats (Messenger & Instagram DMs)" },
  { id: "posts_comments", label: "Posts & Comments" },
  { id: "create_posts", label: "Create & Publish Posts" },
  { id: "ads", label: "Meta Ads" },
  { id: "whatsapp", label: "WhatsApp" },
];

const CONFIG_LABELS = {
  messenger: "Facebook Messenger",
  instagram_unified: "Instagram Chats",
  social_v2: "Facebook & Instagram Comments / Posts",
  ads: "Meta Ads",
  whatsapp: "WhatsApp Business",
};

export default function SocialConnectWizard({ workspaceId, canManage, onUnavailable }) {
  const navigate = useNavigate();
  const toast = useOptionalDashboardToast();

  const [selectedCaps, setSelectedCaps] = useState(["posts_comments"]);
  const [wizard, setWizard] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busyStep, setBusyStep] = useState("");
  const [socialPlatform, setSocialPlatform] = useState("facebook");
  const [unavailable, setUnavailable] = useState(false);

  const loadWizard = useCallback(
    async (id, signal) => {
      if (!id) return;
      setLoading(true);
      try {
        const res = await socialCommentsApi.getWizard(id, signal);
        if (signal?.aborted) return;
        setWizard(res);
      } catch (err) {
        if (signal?.aborted || err.code === "REQUEST_CANCELLED") return;
        if (err?.status === 503) {
          setUnavailable(true);
          onUnavailable?.();
        } else {
          saveSocialWizardId("");
          setWizard(null);
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [onUnavailable],
  );

  useEffect(() => {
    const existingId = readSocialWizardId();
    if (!existingId) return undefined;
    const controller = new AbortController();
    loadWizard(existingId, controller.signal);
    return () => controller.abort();
  }, [loadWizard]);

  async function handleStartWizard() {
    if (!canManage || !selectedCaps.length || loading) return;
    setLoading(true);
    try {
      const res = await socialCommentsApi.startWizard(selectedCaps);
      saveSocialWizardId(res.wizard_id);
      setWizard(res);
    } catch (err) {
      if (err?.status === 503) {
        setUnavailable(true);
        onUnavailable?.();
      } else {
        toast?.error("Could not start wizard", "Please use the single connect buttons.");
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleConnectStep(step) {
    if (!wizard?.wizard_id || busyStep) return;
    const config = step.configuration;
    setBusyStep(config);
    try {
      if (config === "social_v2") {
        const res = await socialCommentsApi.startConnect({ platform: socialPlatform });
        if (!res?.oauth_url) throw new Error("Missing login URL.");
        saveSocialOnboardingContext({
          workspaceId,
          platform: socialPlatform,
          wizardId: wizard.wizard_id,
          wizardConfiguration: config,
        });
        window.location.assign(res.oauth_url);
        return;
      }
      if (config === "messenger" || config === "instagram_unified") {
        navigate("/dashboard/facebook-instagram");
        return;
      }
      if (config === "ads") {
        navigate("/dashboard/advertising/onboarding");
        return;
      }
      if (config === "whatsapp") {
        navigate("/dashboard/whatsapp");
        return;
      }
    } catch {
      toast?.error("Could not start login", "Please try again or skip this step.");
    } finally {
      setBusyStep("");
    }
  }

  async function handleSkip(configuration) {
    if (!wizard?.wizard_id || busyStep) return;
    setBusyStep(configuration);
    try {
      const updated = await socialCommentsApi.skipWizardStep(
        wizard.wizard_id,
        configuration,
      );
      setWizard(updated);
    } catch {
      toast?.error("Could not skip step", "Please try again.");
    } finally {
      setBusyStep("");
    }
  }

  async function handleRetry(configuration) {
    if (!wizard?.wizard_id || busyStep) return;
    setBusyStep(configuration);
    try {
      const updated = await socialCommentsApi.retryWizardStep(
        wizard.wizard_id,
        configuration,
      );
      setWizard(updated);
    } catch {
      toast?.error("Could not retry step", "Please try again.");
    } finally {
      setBusyStep("");
    }
  }

  if (unavailable || !canManage) return null;

  return (
    <Panel>
      <div className="dp-panel-heading">
        <div>
          <h2>Connect Wizard</h2>
          <p className="dp-panel-description" style={{ marginBottom: 0 }}>
            Connect multiple Meta capabilities step by step in one guided flow.
          </p>
        </div>
        {wizard && (
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="dp-secondary-button"
              disabled={loading}
              onClick={() => loadWizard(wizard.wizard_id)}
            >
              <RefreshCw size={13} />
              Refresh
            </button>
            <button
              type="button"
              className="dp-secondary-button"
              onClick={() => {
                saveSocialWizardId("");
                setWizard(null);
              }}
            >
              Start new wizard
            </button>
          </div>
        )}
      </div>

      {!wizard ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {WIZARD_CAPABILITIES.map((cap) => {
              const checked = selectedCaps.includes(cap.id);
              return (
                <label
                  key={cap.id}
                  className={`spc-target-chip ${checked ? "is-selected" : ""}`}
                  style={{ cursor: "pointer" }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setSelectedCaps((old) =>
                        e.target.checked
                          ? [...old, cap.id]
                          : old.filter((x) => x !== cap.id),
                      )
                    }
                  />
                  {cap.label}
                </label>
              );
            })}
          </div>
          <div>
            <button
              type="button"
              className="dp-primary-button"
              disabled={!selectedCaps.length || loading}
              onClick={handleStartWizard}
            >
              <Sparkles size={13} />
              {loading ? "Starting…" : "Start connect wizard"}
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="sc-pill">Status: {wizard.status}</span>
          </div>

          {(wizard.steps || []).map((step) => {
            const done =
              step.state === "connected" || step.state === "skipped_connected";
            return (
              <div className="spc-pub-row" key={step.configuration}>
                <div>
                  <strong>
                    {CONFIG_LABELS[step.configuration] || step.configuration}
                  </strong>{" "}
                  <span className={`sc-pill ${done ? "is-healthy" : step.state === "failed" ? "is-error" : "is-warning"}`}>
                    {step.state === "skipped_connected" ? "Already connected" : step.state}
                  </span>
                  {step.error && (
                    <p style={{ margin: "4px 0 0", color: "#9c3419", fontSize: 11 }}>
                      {step.error}
                    </p>
                  )}
                </div>

                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  {step.state === "pending" && step.configuration === "social_v2" && (
                    <select
                      className="dp-field-control"
                      style={{ minHeight: 32, padding: "0 8px" }}
                      value={socialPlatform}
                      onChange={(e) => setSocialPlatform(e.target.value)}
                    >
                      <option value="facebook">Facebook</option>
                      <option value="instagram">Instagram</option>
                    </select>
                  )}
                  {step.state === "pending" && (
                    <>
                      <button
                        type="button"
                        className="dp-primary-button"
                        disabled={busyStep === step.configuration}
                        onClick={() => handleConnectStep(step)}
                      >
                        Connect
                      </button>
                      <button
                        type="button"
                        className="dp-secondary-button"
                        disabled={busyStep === step.configuration}
                        onClick={() => handleSkip(step.configuration)}
                      >
                        Skip
                      </button>
                    </>
                  )}
                  {step.state === "skipped" && (
                    <button
                      type="button"
                      className="dp-secondary-button"
                      disabled={busyStep === step.configuration}
                      onClick={() => handleRetry(step.configuration)}
                    >
                      Try again
                    </button>
                  )}
                  {step.state === "failed" && (
                    <>
                      <button
                        type="button"
                        className="dp-primary-button"
                        disabled={busyStep === step.configuration}
                        onClick={() => handleRetry(step.configuration)}
                      >
                        Try again
                      </button>
                      <button
                        type="button"
                        className="dp-secondary-button"
                        disabled={busyStep === step.configuration}
                        onClick={() => handleSkip(step.configuration)}
                      >
                        Skip
                      </button>
                    </>
                  )}
                  {done && <CheckCircle2 size={16} />}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}
