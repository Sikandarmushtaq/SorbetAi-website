import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, Clock, AlertCircle, ShieldCheck } from "lucide-react";
import { fetchPublicDataDeletionStatus } from "../../services/dashboard/social-comments.api";
import "./SocialPublicPages.css";

function formatUtcDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

export default function SocialDataDeletionPage() {
  const [searchParams] = useSearchParams();
  const code = (searchParams.get("code") || "").trim();

  const [state, setState] = useState({
    loading: Boolean(code),
    data: null,
    errorCode: code ? "" : "SOCIAL_404",
  });

  // Add <meta name="robots" content="noindex"> as required by Meta data deletion spec
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.appendChild(meta);
    return () => {
      meta.remove();
    };
  }, []);

  const loadStatus = useCallback(
    async (signal) => {
      if (!code) {
        setState({ loading: false, data: null, errorCode: "SOCIAL_404" });
        return;
      }
      try {
        const data = await fetchPublicDataDeletionStatus(code, signal);
        if (signal?.aborted) return;
        setState({ loading: false, data, errorCode: "" });
      } catch (err) {
        if (signal?.aborted || err.code === "REQUEST_CANCELLED") return;
        const normalized =
          err.status === 429 || err.code === "RATE_LIMIT_429"
            ? "RATE_LIMIT_429"
            : err.status === 404 || err.code === "SOCIAL_404"
              ? "SOCIAL_404"
              : "TEMPORARY_ERROR";
        setState({ loading: false, data: null, errorCode: normalized });
      }
    },
    [code],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadStatus(controller.signal);
    return () => controller.abort();
  }, [loadStatus]);

  // Poll at most every 30 seconds while pending or processing
  const status = state.data?.status;
  useEffect(() => {
    if (!code || !["pending", "processing"].includes(status)) return undefined;
    const controller = new AbortController();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        loadStatus(controller.signal);
      }
    }, 30000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [code, status, loadStatus]);

  return (
    <main className="sc-standalone-page">
      <span className="sc-standalone-blob sc-standalone-blob-one" aria-hidden="true" />
      <span className="sc-standalone-blob sc-standalone-blob-two" aria-hidden="true" />

      <section className="sc-standalone-card" aria-live="polite">
        <span className="sc-standalone-eyebrow">
          <ShieldCheck size={14} />
          Bellbee Data Privacy
        </span>

        <h1>
          Data deletion <em>status</em>
        </h1>

        <p className="sc-standalone-lead">
          Check the current status of your Facebook or Instagram data deletion
          request.
        </p>

        {state.loading ? (
          <div className="sc-status-box" role="status">
            <Clock size={20} />
            <div>
              <strong>Checking request…</strong>
              <p>Please wait while we check the status of your confirmation code.</p>
            </div>
          </div>
        ) : state.errorCode === "SOCIAL_404" ? (
          <div className="sc-status-box is-error" role="alert">
            <AlertCircle size={20} />
            <div>
              <strong>Confirmation code not found</strong>
              <p>We do not know this confirmation code.</p>
            </div>
          </div>
        ) : state.errorCode === "RATE_LIMIT_429" ? (
          <div className="sc-status-box is-warning" role="alert">
            <Clock size={20} />
            <div>
              <strong>Too many requests</strong>
              <p>Please try again in a minute.</p>
            </div>
          </div>
        ) : state.errorCode ? (
          <div className="sc-status-box is-warning" role="alert">
            <AlertCircle size={20} />
            <div>
              <strong>Unable to check right now</strong>
              <p>Please try again in a minute.</p>
            </div>
          </div>
        ) : status === "completed" ? (
          <div className="sc-status-box is-success" role="status">
            <CheckCircle2 size={20} />
            <div>
              <strong>Deletion completed</strong>
              <p>
                Your data was deleted on{" "}
                {formatUtcDate(state.data?.completed_at) || "the recorded date"}.
              </p>
            </div>
          </div>
        ) : status === "failed" ? (
          <div className="sc-status-box is-warning" role="status">
            <Clock size={20} />
            <div>
              <strong>Your request is being processed.</strong>
              <p>
                This takes longer than usual.
                {state.data?.requested_at
                  ? ` Requested on ${formatUtcDate(state.data.requested_at)}.`
                  : ""}
              </p>
            </div>
          </div>
        ) : (
          <div className="sc-status-box" role="status">
            <Clock size={20} />
            <div>
              <strong>Your request is being processed.</strong>
              <p>
                {state.data?.requested_at
                  ? `Requested on ${formatUtcDate(state.data.requested_at)}.`
                  : "Your deletion request is currently in progress."}
              </p>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
