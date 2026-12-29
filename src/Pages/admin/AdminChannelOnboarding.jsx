import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAdminToast } from "../../components/admin/AdminToastProvider";
import { MessageCircle, Phone } from "lucide-react";
import { FiInstagram as Instagram } from "react-icons/fi";
import { makePlatformOnboardingApi } from "../../services/admin/platformCommunication/api";
import {
  prepareMetaSdk,
  launchEmbeddedSignup,
} from "../../services/dashboard/meta-sdk";
import {
  listSocialAttempts,
  validUuid,
  socialError,
  validateInstagramAuthorization,
  openInstagramAuthorization,
} from "../../services/dashboard/meta-onboarding.api";

const names = {
  whatsapp: "WhatsApp",
  messenger: "Messenger",
  instagram: "Instagram",
};
const icons = {
  whatsapp: Phone,
  messenger: MessageCircle,
  instagram: Instagram,
};
const terminal = (status) =>
  [
    "completed",
    "failed",
    "expired",
    "cancelled",
    "reauthorization_required",
  ].includes(status);
const label = (value) => String(value || "unknown").replaceAll("_", " ");
export const denialMessage = (reason) =>
  ({
    cancelled: "Meta authorization was cancelled.",
    invalid_state: "The authorization session is invalid. Start again.",
    exchange_failed: "Meta authorization exchange failed.",
    denied: "Meta authorization was denied.",
    error: "Meta authorization failed.",
  })[reason] || "Meta authorization did not complete.";

export default function AdminChannelOnboarding({
  type,
  channel,
  refreshSummary,
  returnId,
  denial,
  onDismissReturn,
}) {
  const api = useMemo(() => makePlatformOnboardingApi(type), [type]);
  const Icon = icons[type];
  const toast = useAdminToast();
  const terminalNotices = useRef(new Map());
  const notifyResult = useCallback((next) => {
    if (!next?.id || !terminal(next.status)) return false;
    const key = `${next.status}:${next.error_code || ""}`;
    if (terminalNotices.current.get(next.id) === key) return true;
    terminalNotices.current.set(next.id, key);
    const message = `${names[type]} setup ${label(next.status)}`;
    const detail = next.error_code ? label(next.error_code) : undefined;
    if (["completed", "cancelled"].includes(next.status)) toast.success(message, detail);
    else if (next.status === "failed") toast.error(message, detail);
    else toast.warning(message, detail);
    return true;
  }, [type, toast]);
  useEffect(() => {
    if (denial) toast.error(`${names[type]} authorization failed`, denial);
  }, [denial, type, toast]);
  const [attempts, setAttempts] = useState([]);
  const [attempt, setAttempt] = useState(null);
  const [assets, setAssets] = useState([]);
  const [assetId, setAssetId] = useState("");
  const [pin, setPin] = useState("");
  const [prepared, setPrepared] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [listError, setListError] = useState("");
  const [pollError, setPollError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const live = useRef(false),
    lock = useRef(false),
    session = useRef(null),
    cleanupPopup = useRef(null);
  const attemptId = attempt?.id,
    status = attempt?.status;
  const clearSession = useCallback(() => {
    cleanupPopup.current?.();
    cleanupPopup.current = null;
    session.current = null;
    if (live.current) setPrepared(false);
  }, []);
  const loadActive = useCallback(
    async (signal) => {
      try {
        const items = await listSocialAttempts(api, signal);
        if (!live.current || signal?.aborted) return;
        setAttempts(items);
        setListError("");
        setAttempt(
          (previous) =>
            previous || (!returnId && items.length === 1 ? items[0] : null),
        );
      } catch (e) {
        if (live.current && !signal?.aborted) setListError(socialError(e));
      } finally {
        if (live.current && !signal?.aborted) setLoading(false);
      }
    },
    [api, returnId],
  );
  useEffect(() => {
    live.current = true;
    const controller = new AbortController();
    if (returnId) {
      if (validUuid(returnId)) setAttempt({ id: returnId, status: "created" });
      else setError("Invalid onboarding return ID.");
    }
    loadActive(controller.signal);
    return () => {
      live.current = false;
      controller.abort();
      clearSession();
    };
  }, [loadActive, returnId, clearSession]);

  useEffect(() => {
    if (!attemptId || terminal(status) || busy || !validUuid(attemptId)) return;
    const controller = new AbortController();
    let timer;
    async function tick() {
      try {
        const next = await api.get(attemptId, controller.signal);
        if (controller.signal.aborted) return;
        if (next?.id !== attemptId || typeof next.status !== "string")
          throw new Error("Invalid attempt response.");
        setAttempt(next);
        setAttempts((old) =>
          old.map((item) =>
            item.id === next.id ? { ...item, ...next } : item,
          ),
        );
        setPollError("");
        if (next.status !== "created") clearSession();
        if (!notifyResult(next)) timer = setTimeout(tick, 2500);
      } catch (e) {
        if (controller.signal.aborted) return;
        setPollError(socialError(e));
        if (![401, 403, 404, 410].includes(e.status))
          timer = setTimeout(tick, 5000);
      }
    }
    tick();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [api, attemptId, status, busy, revision, clearSession, notifyResult]);

  useEffect(() => {
    if (!attemptId || !terminal(status)) return;
    clearSession();
    loadActive();
    refreshSummary();
  }, [attemptId, status, clearSession, loadActive, refreshSummary]);

  useEffect(() => {
    setAssets([]);
    setAssetId("");
    if (
      type === "whatsapp" ||
      status !== "awaiting_asset_selection" ||
      !attemptId
    )
      return;
    const controller = new AbortController();
    api
      .assets(attemptId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          if (!Array.isArray(data?.items))
            throw new Error("Invalid asset list.");
          setAssets(data.items);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(socialError(e));
      });
    return () => controller.abort();
  }, [api, type, attemptId, status, revision]);

  async function run(name, action) {
    if (lock.current) return;
    lock.current = true;
    setBusy(name);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (e) {
      if (live.current) { setError(socialError(e)); toast.error(`${names[type]} setup failed`, socialError(e)); }
    } finally {
      lock.current = false;
      if (live.current) {
        setBusy("");
        setRevision((v) => v + 1);
      }
    }
  }
  function apply(next, expected) {
    if (live.current) {
      if (next?.id !== expected || typeof next.status !== "string")
        throw new Error("Invalid attempt response. Refresh status.");
      setAttempt(next);
    }
  }
  const start = (target) =>
    run("Preparing", async () => {
      const data = await api.create(target);
      if (!live.current) return;
      if (!validUuid(data?.attempt_id) || data.status !== "created")
        throw new Error("Invalid attempt response.");
      setAttempt({
        id: data.attempt_id,
        status: data.status,
        expires_at: data.expires_at,
        kind: data.kind,
      });
      setAttempts((old) => [
        ...old.filter((item) => item.id !== data.attempt_id),
        { id: data.attempt_id, status: "created", can_cancel: true },
      ]);
      if (type === "instagram") {
        session.current = {
          id: data.attempt_id,
          url: validateInstagramAuthorization(data.authorization_url),
        };
      } else {
        if (!data.nonce || !data.app_id || !data.config_id)
          throw new Error("Missing Meta configuration. Cancel and restart.");
        const options = data.fb_login;
        if (
          type === "messenger" &&
          (!options?.config_id ||
            options.response_type !== "code" ||
            options.override_default_response_type !== true)
        )
          throw new Error("Invalid Messenger configuration.");
        const FB = await prepareMetaSdk(data.app_id);
        if (!live.current) return;
        session.current = {
          id: data.attempt_id,
          nonce: data.nonce,
          config: data.config_id,
          FB,
          options,
        };
      }
      setPrepared(true);
      toast.success(`${names[type]} setup prepared`, "Continue with Meta to authorize your account.");
      refreshSummary();
    });
  function launch() {
    const pending = session.current;
    if (
      !pending ||
      pending.id !== attemptId ||
      status !== "created" ||
      lock.current
    )
      return;
    if (Date.parse(attempt.expires_at) <= Date.now()) {
      clearSession();
      setError("Authorization expired. Refresh status.");
      toast.warning("Authorization expired", "Refresh status.");
      return;
    }
    if (type === "instagram") {
      // Preserve the admin session in the original tab; callback has its own route.
      openInstagramAuthorization(pending.url);
      setNotice(
        "Finish authorization in Meta, then return here or use the callback page.",
      );
      return;
    }
    lock.current = true;
    setBusy("Authorizing");
    setError("");
    const done = async (payload) => {
      if (!live.current || session.current !== pending) return;
      setBusy("Completing");
      clearSession(); // nonce and code never persisted or replayed
      try {
        const next = await api.complete(pending.id, pending.nonce, payload);
        apply(next, pending.id);
        if (live.current && !notifyResult(next)) toast.success("Authorization submitted", "Waiting for backend status.");
      } catch (e) {
        if (live.current) {
          const message = socialError(e) + " Refresh before restarting; the authorization code cannot be replayed.";
          setError(message);
          toast.error("Authorization failed", message);
        }
      } finally {
        lock.current = false;
        if (live.current) {
          setBusy("");
          setRevision((v) => v + 1);
        }
      }
    };
    const cancelled = (reason) => {
      if (!live.current || session.current !== pending) return;
      clearSession();
      lock.current = false;
      setBusy("");
      setError(reason);
      toast.warning("Authorization did not complete", reason);
      setRevision((v) => v + 1);
    };
    try {
      if (type === "whatsapp") {
        cleanupPopup.current = launchEmbeddedSignup(
          pending.FB,
          pending.config,
          done,
          cancelled,
          setNotice,
        );
      } else {
        const timer = setTimeout(
          () =>
            cancelled(
              "No Meta response received. Cancel setup or refresh status.",
            ),
          120000,
        );
        cleanupPopup.current = () => clearTimeout(timer);
        pending.FB.login(
          function (response) {
            const code = response?.authResponse?.code;
            if (!code) {
              cancelled(
                "Facebook login was cancelled or did not return a code.",
              );
              return;
            }
            void done({ code });
          },
          {
            config_id: pending.options.config_id,
            response_type: pending.options.response_type,
            override_default_response_type:
              pending.options.override_default_response_type,
          },
        );
      }
    } catch (e) {
      cancelled(socialError(e));
    }
  }
  const mutate = (name, fn) =>
    run(name, async () => {
      clearSession();
      const next = await fn();
      apply(next, attemptId);
      if (!live.current) return;
      if (name === "Retrying") terminalNotices.current.delete(attemptId);
      if (!notifyResult(next)) toast.success(name === "Selecting" ? "Account selection submitted" : name === "Retrying" ? "Retry accepted" : "Cancellation requested", "Waiting for backend status.");
      setPin("");
      await loadActive();
      refreshSummary();
    });
  const pending = attempt && !terminal(status);
  const noSlot =
    !channel ||
    !["allocated", "reserved", "endpoint_limit"].every((k) =>
      Number.isInteger(channel[k]),
    ) ||
    channel.allocated + channel.reserved >= channel.endpoint_limit;
  const blocked = Boolean(
    busy ||
    loading ||
    listError ||
    pollError ||
    pending ||
    attempts.length ||
    channel?.connections?.some((item) => item.status === "disconnecting"),
  );
  const selected = assets.find(
    (item) =>
      item.account_id === assetId &&
      item.eligible &&
      item.account_id === item.endpoint_id,
  );
  return (
    <section className="pc-card pc-onboarding">
      <div className="pc-channel-title">
        <Icon size={22} />
        <h3>{names[type]}</h3>
      </div>
      <p>
        {channel
          ? `${channel.allocated} allocated / ${channel.endpoint_limit} limit · ${channel.reserved} reserved`
          : "Capacity unavailable"}
      </p>
      {denial && (
        <p className="pc-error" role="alert">
          {denial}
        </p>
      )}
      {(error || listError || pollError) && (
        <p className="pc-error" role="alert">
          {error || listError || pollError}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {loading && <p>Checking unfinished setups…</p>}
      {channel?.connections?.map((conn) => (
        <div className="pc-onboard-account" key={conn.id}>
          <strong>
            {conn.display_name || conn.external_account_id || names[type]}
          </strong>
          <small>
            {label(conn.status)} · Version {conn.connection_version}
          </small>
          <button
            disabled={blocked || conn.status === "disconnecting"}
            onClick={() => start(conn.id)}
          >
            {conn.status === "disconnected" ? "Reconnect" : "Reauthorize"}
          </button>
        </div>
      ))}
      {attempts
        .filter((item) => item.id !== attemptId)
        .map((item) => (
          <div className="pc-onboard-account" key={item.id}>
            <strong>Unfinished setup: {label(item.status)}</strong>
            <button
              disabled={Boolean(busy)}
              onClick={() => {
                clearSession();
                setAttempt(item);
                setPollError("");
              }}
            >
              View setup
            </button>
          </div>
        ))}
      {attempt && (
        <div className="pc-onboard-account" aria-live="polite">
          <strong>Setup: {label(status)}</strong>
          {attempt.step && <small>Step: {label(attempt.step)}</small>}
          {attempt.error_code && <small>{label(attempt.error_code)}</small>}
          {attempt.expires_at && status === "created" && (
            <small>
              Expires: {new Date(attempt.expires_at).toLocaleString()}
            </small>
          )}
          {status === "created" && prepared && (
            <button
              className="pc-primary"
              disabled={Boolean(busy || pollError)}
              onClick={launch}
            >
              Continue with {type === "whatsapp" ? "Meta" : "Facebook"}
            </button>
          )}
          {status === "created" && !prepared && !busy && (
            <small>
              Waiting for authorization. If the original login is unavailable,
              cancel and restart.
            </small>
          )}
          {status === "awaiting_asset_selection" && type !== "whatsapp" && (
            <fieldset disabled={Boolean(busy || pollError)}>
              <legend>
                Choose an eligible {type === "messenger" ? "Page" : "account"}
              </legend>
              {assets.map((item) => (
                <label key={item.account_id} className="pc-asset">
                  <input
                    type="radio"
                    name={`platform-${type}-asset`}
                    checked={assetId === item.account_id}
                    disabled={
                      !item.eligible || item.account_id !== item.endpoint_id
                    }
                    onChange={() => setAssetId(item.account_id)}
                  />
                  <span>
                    {item.display_name || item.account_id}
                    <small>
                      {item.eligible
                        ? "Eligible"
                        : label(item.ineligible_reason)}
                    </small>
                  </span>
                </label>
              ))}
              <button
                disabled={!selected}
                onClick={() =>
                  mutate("Selecting", () => api.select(attemptId, selected))
                }
              >
                Confirm account
              </button>
            </fieldset>
          )}
          <div className="pc-inline">
            {pending &&
              (attempts.find((item) => item.id === attemptId)?.can_cancel ??
                attempt.can_cancel) !== false && (
                <button
                  disabled={Boolean(busy && busy !== "Authorizing")}
                  onClick={() => {
                    if (
                      !window.confirm(
                        "Cancel this setup and release its reservation?",
                      )
                    )
                      return;
                    if (busy === "Authorizing") {
                      clearSession();
                      lock.current = false;
                      setBusy("");
                    }
                    mutate("Cancelling", () => api.cancel(attemptId));
                  }}
                >
                  Cancel setup
                </button>
              )}
            {status === "failed" && (
              <>
                {type === "whatsapp" && (
                  <label className="pc-field">
                    WhatsApp PIN (if required)
                    <input
                      type="password"
                      autoComplete="off"
                      inputMode="numeric"
                      maxLength={6}
                      value={pin}
                      onChange={(e) =>
                        setPin(e.target.value.replace(/\D/g, ""))
                      }
                    />
                  </label>
                )}
                <button
                  disabled={Boolean(busy || (pin && pin.length !== 6))}
                  onClick={() =>
                    mutate("Retrying", () => api.retry(attemptId, pin))
                  }
                >
                  Retry setup
                </button>
              </>
            )}
            {(terminal(status) || pollError || denial) && (
              <button
                disabled={Boolean(busy)}
                onClick={() => {
                  clearSession();
                  setAttempt(null);
                  setPollError("");
                  setPin("");
                  if (returnId) onDismissReturn?.();
                  loadActive();
                }}
              >
                Dismiss
              </button>
            )}
            {status === "completed" && (
              <Link to="/admin/support-inbox">Open inbox</Link>
            )}
          </div>
        </div>
      )}
      <div className="pc-inline">
        <button
          className="pc-primary"
          disabled={blocked || noSlot}
          onClick={() => start()}
        >
          {busy || `Connect ${names[type]}`}
        </button>
        <button
          disabled={Boolean(busy)}
          onClick={() => {
            loadActive();
            refreshSummary();
            setRevision((v) => v + 1);
          }}
        >
          Refresh status
        </button>
      </div>
      {noSlot && channel && (
        <small>No additional connection slot available.</small>
      )}
    </section>
  );
}
